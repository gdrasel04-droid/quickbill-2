import React, { useMemo } from 'react';
import { ShopSettings } from '../types';
import {
  buildVatInvoiceQrPayload,
  createQrVectorData,
  generateVatQrPngDataUrl,
  VatQrInvoiceInput,
} from '../utils/vatQrGenerator';

interface VatQrCodeViewProps {
  invoice: VatQrInvoiceInput;
  settings: ShopSettings;
  size?: number;
  className?: string;
}

export const VatQrCodeView: React.FC<VatQrCodeViewProps> = ({
  invoice,
  settings,
  size = 112,
  className = '',
}) => {
  const { payload, pngDataUrl, viewBoxSize, pathD } = useMemo(() => {
    const text = buildVatInvoiceQrPayload(invoice, settings);
    const png = generateVatQrPngDataUrl(invoice, settings, 6);
    const svgData = png ? { viewBoxSize: 0, pathD: '' } : createQrVectorData(text);
    return {
      payload: text,
      pngDataUrl: png,
      viewBoxSize: svgData.viewBoxSize,
      pathD: svgData.pathD,
    };
  }, [invoice, settings]);

  if (pngDataUrl) {
    return (
      <img
        src={pngDataUrl}
        width={size}
        height={size}
        alt={`Invoice QR Code for Invoice ${invoice.id}`}
        className={`block bg-white select-none ${className}`}
        style={{
          width: `${size}px`,
          height: `${size}px`,
          imageRendering: 'pixelated',
        }}
        data-qr-payload-length={payload.length}
        data-invoice-id={invoice.id}
      />
    );
  }

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox={`0 0 ${viewBoxSize} ${viewBoxSize}`}
      shapeRendering="crispEdges"
      role="img"
      aria-label={`Invoice QR Code for Invoice ${invoice.id}`}
      className={className}
      data-qr-payload-length={payload.length}
      data-invoice-id={invoice.id}
    >
      <rect width={viewBoxSize} height={viewBoxSize} fill="#ffffff" />
      <path d={pathD} fill="#000000" />
    </svg>
  );
};
