import React, { useEffect, useMemo, useState } from 'react';
import { ShopSettings } from '../types';
import {
  buildVatInvoiceQrPayload,
  createQrVectorData,
  generateVatQrPngDataUrl,
  getGlobalPublicVerifyBaseUrl,
  subscribeGlobalPublicVerifyBaseUrl,
  VatQrInvoiceInput,
} from '../utils/vatQrGenerator';

interface VatQrCodeViewProps {
  invoice: VatQrInvoiceInput;
  settings: ShopSettings;
  size?: number;
  className?: string;
  shopId?: string;
}

export const VatQrCodeView: React.FC<VatQrCodeViewProps> = ({
  invoice,
  settings,
  size = 128,
  className = '',
  shopId,
}) => {
  const [globalVerifyUrl, setGlobalVerifyUrl] = useState<string>(() =>
    getGlobalPublicVerifyBaseUrl()
  );

  useEffect(() => {
    setGlobalVerifyUrl(getGlobalPublicVerifyBaseUrl());
    return subscribeGlobalPublicVerifyBaseUrl((nextUrl) => {
      setGlobalVerifyUrl(nextUrl);
    });
  }, []);

  const { payload, viewBoxSize, pathD, pngFallbackUrl } = useMemo(() => {
    const text = buildVatInvoiceQrPayload(invoice, settings, shopId, globalVerifyUrl);
    try {
      const svgData = createQrVectorData(text);
      if (svgData.pathD && svgData.viewBoxSize > 0) {
        return {
          payload: text,
          viewBoxSize: svgData.viewBoxSize,
          pathD: svgData.pathD,
          pngFallbackUrl: '',
        };
      }
    } catch {
      // fall through to PNG fallback
    }
    const png = generateVatQrPngDataUrl(invoice, settings, 8, shopId, globalVerifyUrl);
    return {
      payload: text,
      viewBoxSize: 0,
      pathD: '',
      pngFallbackUrl: png,
    };
  }, [invoice, settings, shopId, globalVerifyUrl]);

  if (pathD && viewBoxSize > 0) {
    return (
      <svg
        xmlns="http://www.w3.org/2000/svg"
        width={size}
        height={size}
        viewBox={`0 0 ${viewBoxSize} ${viewBoxSize}`}
        shapeRendering="crispEdges"
        role="img"
        aria-label={`Invoice QR Code for Invoice ${invoice.id}`}
        className={`block bg-white select-none ${className}`}
        style={{
          width: `${size}px`,
          height: `${size}px`,
        }}
        data-qr-payload-length={payload.length}
        data-invoice-id={invoice.id}
      >
        <rect width={viewBoxSize} height={viewBoxSize} fill="#ffffff" />
        <path d={pathD} fill="#000000" />
      </svg>
    );
  }

  return (
    <img
      src={pngFallbackUrl}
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
};
