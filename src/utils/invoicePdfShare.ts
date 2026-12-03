import jsPDF from 'jspdf';
import { A4InvoiceTheme, Invoice, ShopSettings } from '../types';
import { formatCurrency, formatWhatsAppPhoneNumber, generateWhatsAppInvoiceText } from './helpers';
import {
  createInstantInvoiceCanvas,
  preloadLogoImage,
  preloadOptionalImage,
} from './whatsappDispatch';

export interface GeneratedInvoicePdf {
  blob: Blob;
  file: File;
  filename: string;
  sizeKb: number;
  summaryText: string;
}

export interface InvoicePdfShareAttempt {
  sharedNatively: boolean;
  cancelled?: boolean;
  pdf: GeneratedInvoicePdf;
}

export const buildInvoiceShareSummary = (
  invoice: Invoice,
  settings: ShopSettings
): string => {
  return generateWhatsAppInvoiceText(invoice, settings);
};

export const buildInvoiceEmailSubject = (
  invoice: Invoice,
  settings: ShopSettings
): string => {
  const shop = (settings.shopName || 'Shop').trim();
  return `${shop} - Invoice #${invoice.id} (${formatCurrency(invoice.total, settings.currency)})`;
};

export const generateInvoicePdf = async (
  invoice: Invoice,
  settings: ShopSettings,
  themeOverride?: A4InvoiceTheme
): Promise<GeneratedInvoicePdf> => {
  const [logoImg, paymentQrImg] = await Promise.all([
    preloadLogoImage(settings.logoUrl || '/logo.png'),
    preloadOptionalImage(settings.paymentQrUrl),
  ]);

  const canvas = createInstantInvoiceCanvas(
    invoice,
    settings,
    logoImg,
    paymentQrImg,
    themeOverride,
    3
  );

  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const pageWidth = pdf.internal.pageSize.getWidth(); // 210mm
  const pageHeight = pdf.internal.pageSize.getHeight(); // 297mm
  const renderedHeight = (canvas.height * pageWidth) / canvas.width;

  if (renderedHeight <= pageHeight + 2) {
    const imgData = canvas.toDataURL('image/png');
    pdf.addImage(
      imgData,
      'PNG',
      0,
      0,
      pageWidth,
      Math.min(pageHeight, renderedHeight),
      undefined,
      'NONE'
    );
  } else {
    const sliceHeightPx = Math.max(1, Math.floor((canvas.width * pageHeight) / pageWidth));
    let srcY = 0;
    let pageIndex = 0;

    while (srcY < canvas.height) {
      const currSlicePx = Math.min(sliceHeightPx, canvas.height - srcY);
      const pageCanvas = document.createElement('canvas');
      pageCanvas.width = canvas.width;
      pageCanvas.height = currSlicePx;
      const pCtx = pageCanvas.getContext('2d');
      if (pCtx) {
        pCtx.fillStyle = '#ffffff';
        pCtx.fillRect(0, 0, pageCanvas.width, pageCanvas.height);
        pCtx.drawImage(
          canvas,
          0,
          srcY,
          canvas.width,
          currSlicePx,
          0,
          0,
          canvas.width,
          currSlicePx
        );
      }

      if (pageIndex > 0) {
        pdf.addPage();
      }
      const sliceHeightMm = (currSlicePx * pageWidth) / canvas.width;
      const pageImgData = pageCanvas.toDataURL('image/png');
      pdf.addImage(pageImgData, 'PNG', 0, 0, pageWidth, sliceHeightMm, undefined, 'NONE');

      srcY += currSlicePx;
      pageIndex += 1;
    }
  }

  const safeId = (invoice.id || 'INV').replace(/[^a-zA-Z0-9_-]/g, '_');
  const filename = `Invoice-${safeId}.pdf`;
  const blob = pdf.output('blob');
  const file = new File([blob], filename, { type: 'application/pdf' });
  const sizeKb = Math.max(1, Math.round(blob.size / 1024));
  const summaryText = buildInvoiceShareSummary(invoice, settings);

  return {
    blob,
    file,
    filename,
    sizeKb,
    summaryText,
  };
};

export const triggerBlobDownload = (blob: Blob, filename: string): void => {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  setTimeout(() => {
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }, 1000);
};

export const canNativeSharePdfFile = (file?: File): boolean => {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') {
    return false;
  }
  if (typeof navigator.canShare !== 'function') {
    return false;
  }
  try {
    const testFile = file || new File([''], 'test.pdf', { type: 'application/pdf' });
    return navigator.canShare({ files: [testFile] });
  } catch {
    return false;
  }
};

export const shareInvoicePdf = async (
  invoice: Invoice,
  settings: ShopSettings,
  themeOverride?: A4InvoiceTheme
): Promise<InvoicePdfShareAttempt> => {
  const pdf = await generateInvoicePdf(invoice, settings, themeOverride);
  const title = buildInvoiceEmailSubject(invoice, settings);

  if (canNativeSharePdfFile(pdf.file)) {
    try {
      await navigator.share({
        files: [pdf.file],
        title,
        text: pdf.summaryText,
      });
      return { sharedNatively: true, pdf };
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        return { sharedNatively: true, cancelled: true, pdf };
      }
      // Fall through to rich Share Modal with download + app links
    }
  }

  return {
    sharedNatively: false,
    pdf,
  };
};

export const getShareChannelLinks = (
  invoice: Invoice,
  settings: ShopSettings,
  summaryText: string
) => {
  const cleanPhone = formatWhatsAppPhoneNumber(invoice.customerPhone || '');
  const encodedText = encodeURIComponent(summaryText);
  const subject = encodeURIComponent(buildInvoiceEmailSubject(invoice, settings));

  const whatsappUrl = cleanPhone
    ? `https://api.whatsapp.com/send?phone=${cleanPhone}&text=${encodedText}`
    : `https://api.whatsapp.com/send?text=${encodedText}`;

  const telegramUrl = `https://t.me/share/url?url=${encodeURIComponent(
    settings.shopName || 'Invoice'
  )}&text=${encodedText}`;

  const emailUrl = `mailto:?subject=${subject}&body=${encodedText}`;
  const messengerUrl = `https://www.messenger.com/`;

  return {
    whatsappUrl,
    telegramUrl,
    emailUrl,
    messengerUrl,
  };
};
