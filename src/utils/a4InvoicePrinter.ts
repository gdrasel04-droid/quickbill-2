import { Invoice, ShopSettings } from '../types';
import {
  computeA4InvoiceBreakdown,
  getInvoiceVisualPalette,
} from './invoiceFormatting';
import { generateVatQrPngDataUrl, shouldShowVatQr } from './vatQrGenerator';

function escapeHtml(text: string = ''): string {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

export function buildA4InvoiceDocument(
  invoice: Invoice,
  settings: ShopSettings
): {
  fullHtml: string;
  bodyInnerHtml: string;
  innerCss: string;
  docTitle: string;
} {
  const isBw = settings.a4PrintColorMode === 'bw';
  const palette = getInvoiceVisualPalette(settings.a4InvoiceTheme, isBw);
  const b = computeA4InvoiceBreakdown(invoice, settings);
  const decimals = b.currInfo.decimals;
  const currShort = b.currInfo.short;

  const logoSize = Math.max(36, Math.min(58, Number(settings.logoSizePx) || 48));
  const qrSize = Math.max(44, Math.min(72, Number(settings.paymentQrSizePx) || 64));
  const hasPaymentQr = Boolean(b.paymentQrUrl);
  const showVatQr = shouldShowVatQr(settings, invoice);
  const vatQrDataUrl = showVatQr ? generateVatQrPngDataUrl(invoice, settings, 8) : '';

  const invoiceBadgeLabel = b.showVat
    ? b.countryLabels.isBD
      ? 'TAX INVOICE / মূসক চালান'
      : 'TAX INVOICE / فاتورة ضريبية'
    : 'SALES INVOICE / فاتورة مبيعات';

  const statusPillBg =
    b.statusBadgeTone === 'emerald'
      ? isBw
        ? '#f1f5f9'
        : '#d1fae5'
      : b.statusBadgeTone === 'amber'
      ? '#fef3c7'
      : '#ffe4e6';
  const statusPillColor =
    b.statusBadgeTone === 'emerald'
      ? isBw
        ? '#000000'
        : '#065f46'
      : b.statusBadgeTone === 'amber'
      ? '#92400e'
      : '#9f1239';

  const itemsRowsHtml = b.items
    .map((item) => {
      return `
        <tr>
          <td class="col-num">${item.index}</td>
          <td class="col-item">
            <div class="item-name">${escapeHtml(item.productName)}${
              item.isService ? ' <span class="svc-tag">REPAIR &amp; SERVICE</span>' : ''
            }</div>
            ${
              item.warranty
                ? `<div class="warr-pill">Warranty: ${escapeHtml(item.warranty)} &bull; Verified &#10003;</div>`
                : ''
            }
            ${
              item.skuOrSerialLine
                ? `<div class="item-serial">${escapeHtml(item.skuOrSerialLine)}</div>`
                : ''
            }
          </td>
          <td class="col-qty">${item.qty}</td>
          ${
            b.showVat
              ? `
            <td class="col-numval">${item.unitExVat.toFixed(decimals)} ${escapeHtml(currShort)}</td>
            <td class="col-numval">${item.unitVat.toFixed(decimals)} ${escapeHtml(currShort)}</td>
            <td class="col-numval strong">${item.unitInclVat.toFixed(decimals)} ${escapeHtml(currShort)}</td>
            <td class="col-total">${item.lineTotalInclVat.toFixed(decimals)} ${escapeHtml(currShort)}</td>
          `
              : `
            <td class="col-numval">${item.unitExVat.toFixed(decimals)} ${escapeHtml(currShort)}</td>
            <td class="col-total">${item.lineTotalInclVat.toFixed(decimals)} ${escapeHtml(currShort)}</td>
          `
          }
        </tr>
      `;
    })
    .join('');

  const claims = Array.isArray(invoice.warrantyClaims) ? invoice.warrantyClaims : [];
  const claimsHtml =
    claims.length > 0
      ? `
      <div class="claims-box">
        <div class="claims-title">WARRANTY REPLACEMENT / SERVICE LOG (${claims.length}x)</div>
        ${claims
          .map(
            (cl, i) => `
          <div class="claim-row">
            <div><strong>#${cl.claimNumber || i + 1} (${escapeHtml(cl.actionType)})</strong> &mdash; ${escapeHtml(cl.productName)}</div>
            <div class="claim-sub">Remark: ${escapeHtml(cl.issueRemark)}${
              cl.replacementImei ? ` &bull; New IMEI: ${escapeHtml(cl.replacementImei)}` : ''
            }</div>
          </div>
        `
          )
          .join('')}
      </div>
    `
      : '';

  const isSettled = b.dueAmount <= 0.001;

  const innerCss = `
    * { box-sizing: border-box; margin: 0; padding: 0; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
    @page { size: A4 portrait; margin: 8mm; }
    html, body { background: #ffffff; color: #0f172a; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif; font-size: 10.5px; line-height: 1.4; }
    .a4-sheet { width: 100%; max-width: 194mm; margin: 0 auto; background: #ffffff; }
    .header-box { display: flex; justify-content: space-between; align-items: flex-start; gap: 14px; background: ${palette.headerBg}; border: 1.2px solid ${palette.headerBorder}; border-radius: 10px; padding: 12px 14px; margin-bottom: 10px; }
    .brand-left { flex: 1; min-width: 0; }
    .brand-top { display: flex; align-items: center; gap: 10px; }
    .shop-logo { width: ${logoSize}px; height: ${logoSize}px; object-fit: contain; border-radius: 8px; border: 1px solid ${palette.logoBorder}; background: #ffffff; padding: 2px; flex-shrink: 0; }
    .shop-logo-fallback { width: ${logoSize}px; height: ${logoSize}px; border-radius: 8px; background: ${palette.tableHeaderBg}; color: #ffffff; font-weight: 800; font-size: 13px; display: flex; align-items: center; justify-content: center; flex-shrink: 0; }
    .shop-title { font-size: 17px; font-weight: 900; color: ${palette.titleColor}; line-height: 1.15; }
    .shop-lines { margin-top: 6px; font-size: 10px; color: #334155; line-height: 1.45; }
    .shop-reg { margin-top: 3px; font-size: 9.5px; font-weight: 700; color: ${palette.accentText}; }
    .header-right { display: flex; align-items: flex-start; gap: 12px; flex-shrink: 0; }
    .inv-meta { text-align: right; }
    .inv-pill { display: inline-block; background: ${palette.badgeBg}; border: 1.5px solid ${palette.badgeBorder}; color: ${palette.badgeText}; padding: 4px 11px; border-radius: 7px; font-size: 10px; font-weight: 800; margin-bottom: 6px; }
    .meta-line { font-size: 9.5px; color: #64748b; line-height: 1.55; }
    .meta-line strong { font-family: monospace; color: #0f172a; font-size: 10px; }
    .pay-qr-box { display: flex; flex-direction: column; align-items: center; text-align: center; }
    .pay-qr-box img { width: ${qrSize}px; height: ${qrSize}px; object-fit: contain; border: 1px solid #cbd5e1; border-radius: 6px; padding: 2px; background: #ffffff; image-rendering: pixelated; }
    .pay-qr-label { font-size: 8px; font-weight: 800; color: #0f172a; margin-top: 3px; text-transform: uppercase; }
    .status-alert { margin-bottom: 10px; padding: 7px 12px; border-radius: 8px; border: 1px solid #fda4af; background: #fff1f2; color: #881337; font-size: 10px; font-weight: 800; display: flex; justify-content: space-between; }
    .info-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-bottom: 10px; }
    .info-card { background: ${palette.cardBg}; border: 1px solid ${palette.cardBorder}; border-radius: 9px; padding: 10px 12px; display: flex; flex-direction: column; justify-content: space-between; }
    .card-hd { font-size: 8.5px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.4px; color: ${palette.cardLabel}; margin-bottom: 5px; }
    .cust-name { font-size: 12.5px; font-weight: 800; color: #0f172a; }
    .cust-sub { font-size: 10px; color: #475569; margin-top: 2px; }
    .stat-row { display: flex; justify-content: space-between; align-items: center; font-size: 10px; margin-bottom: 3px; color: #64748b; }
    .stat-row strong { color: #0f172a; }
    .stat-pill { background: ${statusPillBg}; color: ${statusPillColor}; padding: 1.5px 8px; border-radius: 999px; font-size: 8.5px; font-weight: 800; }
    .card-foot { border-top: 1px solid #e2e8f0; margin-top: 7px; padding-top: 5px; font-size: 9.5px; color: #475569; display: flex; justify-content: space-between; }
    .table-wrap { border: 1px solid ${palette.tableBorder}; border-radius: 8px; overflow: hidden; margin-bottom: 10px; }
    table { width: 100%; border-collapse: collapse; }
    thead th { background: ${palette.tableHeaderBg}; color: ${palette.tableHeaderText}; font-size: 9.5px; font-weight: 800; padding: 7px 8px; text-align: left; }
    thead th .sub-ar { display: block; font-size: 8.5px; font-weight: 600; opacity: 0.9; }
    thead th.col-num { width: 26px; text-align: center; }
    thead th.col-qty { width: 36px; text-align: center; }
    thead th.col-numval, thead th.col-total { text-align: right; white-space: nowrap; }
    tbody td { padding: 7px 8px; border-top: 1px solid #e2e8f0; vertical-align: top; font-size: 10px; }
    tbody td.col-num, tbody td.col-qty { text-align: center; font-weight: 700; font-family: monospace; }
    tbody td.col-numval, tbody td.col-total { text-align: right; font-family: monospace; white-space: nowrap; color: #334155; }
    tbody td.col-numval.strong, tbody td.col-total { font-weight: 800; color: #0f172a; }
    .item-name { font-weight: 700; color: #0f172a; font-size: 10.5px; }
    .svc-tag { font-size: 8px; background: #d1fae5; color: #065f46; padding: 1px 5px; border-radius: 4px; font-weight: 800; }
    .warr-pill { display: inline-block; margin-top: 4px; padding: 2px 7px; border-radius: 4px; background: ${palette.warrantyBg}; border: 1px solid ${palette.warrantyBorder}; color: ${palette.warrantyText}; font-size: 8.5px; font-weight: 700; }
    .item-serial { margin-top: 3px; font-family: monospace; font-size: 8.5px; color: #64748b; }
    .notes-strip { background: ${palette.notesBg}; border: 1px solid ${palette.notesBorder}; border-radius: 7px; padding: 7px 10px; margin-bottom: 10px; font-size: 9.5px; color: #334155; }
    .notes-strip strong { color: ${palette.notesText}; display: block; margin-bottom: 1px; }
    .bottom-split { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-bottom: 12px; align-items: stretch; }
    .qr-card { border: 1px solid ${palette.tableBorder}; border-radius: 9px; padding: 10px 12px; background: #ffffff; display: flex; flex-direction: column; justify-content: space-between; }
    .qr-title { font-size: 8.5px; font-weight: 800; color: #475569; text-transform: uppercase; margin-bottom: 6px; }
    .qr-body { display: flex; align-items: center; gap: 10px; }
    .qr-img { width: 98px; height: 98px; background: #ffffff; border: 1px solid #cbd5e1; border-radius: 6px; padding: 3px; image-rendering: pixelated; image-rendering: crisp-edges; flex-shrink: 0; }
    .qr-details { font-size: 9px; color: #475569; line-height: 1.45; min-width: 0; }
    .qr-details strong { display: block; font-family: monospace; color: #0f172a; font-size: 9.5px; }
    .qr-legal { border-top: 1px solid #e2e8f0; margin-top: 8px; padding-top: 5px; font-size: 8.5px; color: #64748b; }
    .totals-card { background: ${palette.totalsBg}; border: 1px solid ${palette.totalsBorder}; border-radius: 9px; padding: 10px 12px; }
    .tot-row { display: flex; justify-content: space-between; font-size: 10px; padding: 2px 0; color: #475569; }
    .tot-row strong { font-family: monospace; color: #0f172a; }
    .tot-grand { border-top: 1px solid #cbd5e1; margin-top: 5px; padding-top: 6px; display: flex; justify-content: space-between; align-items: baseline; }
    .tot-grand span:first-child { font-size: 12px; font-weight: 800; color: #0f172a; }
    .tot-grand span:last-child { font-size: 15px; font-weight: 900; font-family: monospace; color: ${palette.grandTotalColor}; }
    .words-box { background: #ffffff; border: 1px solid #e2e8f0; border-radius: 6px; padding: 6px 8px; margin: 7px 0; }
    .words-lbl { font-size: 8px; font-weight: 800; color: #64748b; text-transform: uppercase; }
    .words-val { font-size: 9.5px; font-weight: 700; color: #0f172a; margin-top: 1px; }
    .bal-pill { margin-top: 5px; padding: 5px 8px; border-radius: 6px; background: ${isSettled ? palette.balanceBg : '#fff1f2'}; border: 1px solid ${isSettled ? palette.balanceBorder : '#fecdd3'}; color: ${isSettled ? palette.balanceText : '#be123c'}; display: flex; justify-content: space-between; font-size: 10px; font-weight: 800; }
    .bal-pill span:last-child { font-family: monospace; }
    .terms-sec { margin-bottom: 9px; font-size: 9px; color: #475569; line-height: 1.45; white-space: pre-line; }
    .terms-hd { font-size: 9.5px; font-weight: 800; color: #0f172a; margin-bottom: 2px; }
    .claims-box { margin-bottom: 10px; padding: 7px 10px; border-radius: 8px; border: 1px solid #fcd34d; background: #fffbeb; font-size: 9px; }
    .claims-title { font-weight: 800; color: #92400e; margin-bottom: 4px; }
    .claim-row { padding-top: 3px; color: #1e293b; }
    .claim-sub { color: #475569; font-size: 8.5px; }
    .thank-banner { background: ${palette.thankYouBg}; border: 1px solid ${palette.thankYouBorder}; border-radius: 9px; padding: 8px 12px; text-align: center; margin: 10px 0 18px; }
    .thank-en { font-size: 11px; font-weight: 800; color: ${palette.thankYouText}; }
    .thank-ar { font-size: 9.5px; color: #475569; margin-top: 2px; }
    .sig-row { display: flex; justify-content: space-between; margin-top: 12px; }
    .sig-col { width: 210px; border-top: 1px solid #cbd5e1; padding-top: 4px; font-size: 8.5px; font-weight: 700; color: #64748b; text-transform: uppercase; }
    .sig-col.right { text-align: right; }
    .foot-meta { border-top: 1px solid #e2e8f0; margin-top: 10px; padding-top: 5px; display: flex; justify-content: space-between; font-size: 8.5px; color: #64748b; }
  `;

  const bodyInnerHtml = `
    <div class="a4-sheet">
      <div class="header-box">
        <div class="brand-left">
          <div class="brand-top">
            ${
              b.logoUrl
                ? `<img src="${escapeHtml(b.logoUrl)}" alt="Logo" class="shop-logo" />`
                : `<div class="shop-logo-fallback">${escapeHtml(b.shopName.slice(0, 4).toUpperCase())}</div>`
            }
            <div class="shop-title">${escapeHtml(b.shopName)}</div>
          </div>
          <div class="shop-lines">
            ${b.address ? `<div>&#128205; ${escapeHtml(b.address)}</div>` : ''}
            ${
              b.phone || b.email
                ? `<div>${b.phone ? `Tel: ${escapeHtml(b.phone)}` : ''}${b.phone && b.email ? ' &nbsp;&nbsp; ' : ''}${b.email ? `Email: ${escapeHtml(b.email)}` : ''}</div>`
                : ''
            }
          </div>
          ${
            b.crNumber || b.tinNumber || (b.showVat && b.vatTrn)
              ? `<div class="shop-reg">
                  ${b.crNumber ? `${escapeHtml(b.countryLabels.regShort)} No: ${escapeHtml(b.crNumber)}` : ''}
                  ${b.tinNumber ? ` &nbsp;&nbsp; e-TIN: ${escapeHtml(b.tinNumber)}` : ''}
                  ${b.showVat && b.vatTrn ? ` &nbsp;&nbsp; ${escapeHtml(b.countryLabels.taxShort)}: ${escapeHtml(b.vatTrn)}` : ''}
                </div>`
              : ''
          }
        </div>
        <div class="header-right">
          <div class="inv-meta">
            <div class="inv-pill">${invoiceBadgeLabel}</div>
            <div class="meta-line">Invoice Number: <strong>${escapeHtml(invoice.id)}</strong></div>
            <div class="meta-line">Invoice Date: <strong>${escapeHtml(b.invoiceDateYmd)}</strong></div>
            <div class="meta-line">Invoice Time: <strong>${escapeHtml(b.invoiceTime12h || '—')}</strong></div>
            <div class="meta-line">Staff / Salesman: <strong>${escapeHtml(b.staffName)}</strong></div>
          </div>
          ${
            hasPaymentQr
              ? `
            <div class="pay-qr-box">
              <img src="${escapeHtml(b.paymentQrUrl)}" alt="Payment QR" />
              <div class="pay-qr-label">${escapeHtml(b.paymentQrLabel)}</div>
            </div>
          `
              : ''
          }
        </div>
      </div>

      ${
        invoice.invoiceStatus && invoice.invoiceStatus !== 'Active'
          ? `
        <div class="status-alert">
          <span>INVOICE STATUS: ${escapeHtml(invoice.invoiceStatus.toUpperCase())}${invoice.returnReason ? ` &mdash; ${escapeHtml(invoice.returnReason)}` : ''}</span>
          ${(Number(invoice.refundAmount) || 0) > 0 ? `<span>Refunded: ${(Number(invoice.refundAmount) || 0).toFixed(decimals)} ${escapeHtml(currShort)}</span>` : ''}
        </div>
      `
          : ''
      }

      <div class="info-grid">
        <div class="info-card">
          <div>
            <div class="card-hd">BILLED TO / CUSTOMER INFORMATION (بيانات العميل)</div>
            <div class="cust-name">${escapeHtml(b.customerName)}</div>
            <div class="cust-sub">Phone: ${escapeHtml(b.customerPhone || 'N/A')}</div>
          </div>
          <div class="card-foot">
            <span>Customer Account:</span>
            <strong>${escapeHtml(b.customerAccountType)}</strong>
          </div>
        </div>
        <div class="info-card">
          <div>
            <div class="card-hd">TRANSACTION &amp; ACCOUNTING STATUS</div>
            <div class="stat-row"><span>Invoice Status:</span><span class="stat-pill">${escapeHtml(b.statusBadgeText)}</span></div>
            <div class="stat-row"><span>Payment Channel:</span><strong>${escapeHtml(invoice.paymentMethod || 'Cash')}</strong></div>
            <div class="stat-row"><span>Currency:</span><strong>${escapeHtml(b.currInfo.fullName)}</strong></div>
          </div>
          <div class="card-foot">
            <span>${b.showVat && b.vatTrn ? 'VAT Registration No:' : 'Invoice Reference:'}</span>
            <strong style="font-family:monospace;">${escapeHtml(b.showVat && b.vatTrn ? b.vatTrn : invoice.id)}</strong>
          </div>
        </div>
      </div>

      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th class="col-num">#</th>
              <th>Item Description &amp; Specifications <span class="sub-ar">اسم المنتج والمواصفات والرقم التسلسلي</span></th>
              <th class="col-qty">Qty</th>
              ${
                b.showVat
                  ? `
                <th class="col-numval">Unit/Price</th>
                <th class="col-numval">VAT/${b.vatRate}%</th>
                <th class="col-numval">Unit/Incld VAT</th>
                <th class="col-total">Total Incld VAT</th>
              `
                  : `
                <th class="col-numval">Unit Price</th>
                <th class="col-total">Total</th>
              `
              }
            </tr>
          </thead>
          <tbody>
            ${itemsRowsHtml}
          </tbody>
        </table>
      </div>

      ${
        b.notesLine
          ? `<div class="notes-strip"><strong>Invoice Notes &amp; Special Remarks:</strong>${escapeHtml(b.notesLine)}</div>`
          : ''
      }

      <div class="bottom-split">
        <div class="qr-card">
          ${
            showVatQr
              ? `
            <div>
              <div class="qr-title">VAT VERIFICATION QR</div>
              <div class="qr-body">
                ${vatQrDataUrl ? `<img src="${vatQrDataUrl}" alt="VAT Verification QR" class="qr-img" />` : ''}
                <div class="qr-details">
                  <div>${escapeHtml(b.countryLabels.taxShort)} (TRN): <strong>${escapeHtml(b.vatTrn || 'N/A')}</strong></div>
                  <div>Invoice Ref: <strong>${escapeHtml(invoice.id)}</strong></div>
                  <div>Total VAT: <strong>${b.tax.toFixed(decimals)} ${escapeHtml(currShort)} (${b.vatRate}%)</strong></div>
                  <div>Total Incl. VAT: <strong>${b.grandTotal.toFixed(decimals)} ${escapeHtml(currShort)}</strong></div>
                  <div>Paid / Due: <strong>${b.paidAmount.toFixed(decimals)} ${escapeHtml(currShort)} / ${b.dueAmount.toFixed(decimals)} ${escapeHtml(currShort)}</strong></div>
                </div>
              </div>
            </div>
            <div class="qr-legal">${b.countryLabels.isBD ? 'Bangladesh NBR VAT Verification Data' : 'Bahrain NBR Official VAT Verification Data'}</div>
          `
              : `
            <div>
              <div class="qr-title">INVOICE SUMMARY &amp; VERIFICATION</div>
              <div class="qr-details" style="margin-top:4px;">
                <div style="margin-bottom:4px;">Invoice Ref: <strong>${escapeHtml(invoice.id)}</strong></div>
                <div style="margin-bottom:4px;">Payment Method: <strong>${escapeHtml(invoice.paymentMethod || 'Cash')}</strong></div>
                <div style="margin-bottom:4px;">Total Items: <strong>${b.items.reduce((s, it) => s + it.qty, 0)} Units</strong></div>
                <div style="margin-bottom:4px;">Paid / Due: <strong>${b.paidAmount.toFixed(decimals)} ${escapeHtml(currShort)} / ${b.dueAmount.toFixed(decimals)} ${escapeHtml(currShort)}</strong></div>
                <div>Staff: <strong>${escapeHtml(b.staffName)}</strong></div>
              </div>
            </div>
            <div class="qr-legal">Official Electronic Invoice &bull; ${escapeHtml(b.shopName)}</div>
          `
          }
        </div>

        <div class="totals-card">
          <div class="tot-row"><span>Subtotal (Net Amount):</span><strong>${b.subtotalNet.toFixed(decimals)} ${escapeHtml(currShort)}</strong></div>
          ${b.discount > 0 ? `<div class="tot-row" style="color:#b45309;"><span>Discount:</span><strong style="color:#b45309;">-${b.discount.toFixed(decimals)} ${escapeHtml(currShort)}</strong></div>` : ''}
          ${b.showVat ? `<div class="tot-row"><span>VAT ${b.vatRate}%:</span><strong>${b.isExclusiveVat ? '+' : ''}${b.tax.toFixed(decimals)} ${escapeHtml(currShort)}</strong></div>` : ''}
          <div class="tot-grand"><span>Grand Total</span><span>${b.grandTotal.toFixed(decimals)} ${escapeHtml(currShort)}</span></div>

          <div class="words-box">
            <div class="words-lbl">TOTAL AMOUNT IN WORDS:</div>
            <div class="words-val">${escapeHtml(b.amountInWordsLine)}</div>
          </div>

          <div class="tot-row"><span>Payment Method:</span><strong>${escapeHtml(invoice.paymentMethod || 'Cash')}</strong></div>
          <div class="tot-row"><span>Received:</span><strong>${b.paidAmount.toFixed(decimals)} ${escapeHtml(currShort)}</strong></div>

          <div class="bal-pill">
            <span>Balance</span>
            <span>${
              isSettled
                ? `${(0).toFixed(decimals)} ${escapeHtml(b.currInfo.code)} (Settled)`
                : `${b.dueAmount.toFixed(decimals)} ${escapeHtml(b.currInfo.code)} (Due)`
            }</span>
          </div>

          ${b.advanceUsed > 0.0001 ? `<div class="tot-row" style="margin-top:4px;"><span>Advance Used:</span><strong>${b.advanceUsed.toFixed(decimals)} ${escapeHtml(currShort)}</strong></div>` : ''}
          ${b.changeReturned > 0.001 ? `<div class="tot-row" style="margin-top:4px;"><span>Change Returned:</span><strong>${b.changeReturned.toFixed(decimals)} ${escapeHtml(currShort)}</strong></div>` : ''}
          ${b.discount > 0 ? `<div class="tot-row" style="margin-top:4px;color:${palette.grandTotalColor};"><span>You Saved:</span><strong style="color:${palette.grandTotalColor};">${b.discount.toFixed(decimals)} ${escapeHtml(currShort)}</strong></div>` : ''}
        </div>
      </div>

      ${
        b.exchangeTerms
          ? `<div class="terms-sec"><div class="terms-hd">TERMS &amp; EXCHANGE CONDITIONS / الشروط وسياسة الاستبدال</div>${escapeHtml(b.exchangeTerms)}</div>`
          : ''
      }
      ${
        b.invoiceTerms
          ? `<div class="terms-sec"><div class="terms-hd">INVOICE TERMS &amp; CONDITIONS / الشروط والأحكام</div>${escapeHtml(b.invoiceTerms)}</div>`
          : ''
      }
      ${claimsHtml}

      <div class="thank-banner">
        <div class="thank-en">Thank you for shopping with ${escapeHtml(b.shopName)}!</div>
        <div class="thank-ar">شكراً لتسوقكم معنا ويسعدنا دائماً تقديم أفضل الخدمات لكم</div>
      </div>

      <div class="sig-row">
        <div class="sig-col">AUTHORIZED SIGNATORY &amp; STAMP / ختم وتوقيع المحل</div>
        <div class="sig-col right">CUSTOMER ACCEPTANCE SIGNATURE / توقيع المستلم</div>
      </div>

      <div class="foot-meta">
        <span>${escapeHtml(b.shopName)}</span>
        <span>Staff / Salesman: ${escapeHtml(b.staffName)}</span>
        <span>${escapeHtml(b.customerName)}</span>
      </div>
    </div>
  `;

  const docTitle = `Invoice_${invoice.id}`;
  const fullHtml = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(docTitle)}</title>
  <style>${innerCss}</style>
</head>
<body>${bodyInnerHtml}</body>
</html>`;

  return { fullHtml, bodyInnerHtml, innerCss, docTitle };
}

export function printA4InvoiceDocument(
  invoice: Invoice,
  settings: ShopSettings,
  immediate: boolean = true
): void {
  if (typeof document === 'undefined') return;
  const built = buildA4InvoiceDocument(invoice, settings);

  document.getElementById('quickbill-thermal-print-root')?.remove();
  document.getElementById('quickbill-thermal-page-style')?.remove();
  document.getElementById('a4-invoice-print-frame')?.remove();
  document.body.classList.remove('printing-thermal-portal');

  const isElectron =
    typeof navigator !== 'undefined' && /Electron|Nativefier/i.test(navigator.userAgent);

  if (isElectron) {
    const styleEl = document.createElement('style');
    styleEl.id = 'quickbill-thermal-page-style';
    styleEl.textContent = `
      @page { size: A4 portrait; margin: 8mm; }
      #quickbill-thermal-print-root { display: none; }
      @media print {
        body.printing-thermal-portal > *:not(#quickbill-thermal-print-root) { display: none !important; }
        body.printing-thermal-portal #quickbill-thermal-print-root { display: block !important; width: 100% !important; background: #fff !important; }
        ${built.innerCss}
      }
    `;
    document.head.appendChild(styleEl);

    const portalEl = document.createElement('div');
    portalEl.id = 'quickbill-thermal-print-root';
    portalEl.innerHTML = built.bodyInnerHtml;
    document.body.appendChild(portalEl);
    document.body.classList.add('printing-thermal-portal');

    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      window.removeEventListener('afterprint', cleanup);
      document.getElementById('quickbill-thermal-print-root')?.remove();
      document.getElementById('quickbill-thermal-page-style')?.remove();
      document.body.classList.remove('printing-thermal-portal');
    };
    window.addEventListener('afterprint', cleanup, { once: true });
    setTimeout(cleanup, 90000);

    setTimeout(() => {
      try {
        window.focus();
        window.print();
      } catch {
        cleanup();
      }
    }, immediate ? 0 : 80);
    return;
  }

  const iframe = document.createElement('iframe');
  iframe.id = 'a4-invoice-print-frame';
  iframe.style.position = 'fixed';
  iframe.style.top = '-9999px';
  iframe.style.left = '-9999px';
  iframe.style.width = '794px';
  iframe.style.height = '1123px';
  iframe.style.border = '0';
  iframe.style.opacity = '0';
  iframe.setAttribute('aria-hidden', 'true');
  document.body.appendChild(iframe);

  const doc = iframe.contentWindow?.document;
  if (!doc) {
    window.print();
    return;
  }
  doc.open();
  doc.write(built.fullHtml);
  doc.close();

  const runPrint = () => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } catch {
      window.print();
    } finally {
      setTimeout(() => iframe.remove(), 5000);
    }
  };

  const pendingImgs = Array.from(doc.images || []).filter((i) => !i.complete);
  if (pendingImgs.length === 0) {
    setTimeout(runPrint, immediate ? 0 : 80);
  } else {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      setTimeout(runPrint, 40);
    };
    const t = setTimeout(done, 450);
    Promise.all(
      pendingImgs.map(
        (img) =>
          new Promise<void>((res) => {
            img.addEventListener('load', () => res(), { once: true });
            img.addEventListener('error', () => res(), { once: true });
          })
      )
    ).then(() => {
      clearTimeout(t);
      done();
    });
  }
}
