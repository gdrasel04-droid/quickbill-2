import React, { useEffect, useRef } from 'react';
import JsBarcode from 'jsbarcode';

interface BarcodeViewProps {
  value: string;
  format?: 'CODE128' | 'EAN13' | 'UPC';
  width?: number;
  height?: number;
  displayValue?: boolean;
  fontSize?: number;
  className?: string;
}

export const BarcodeView: React.FC<BarcodeViewProps> = ({
  value,
  format = 'CODE128',
  width = 1.6,
  height = 42,
  displayValue = true,
  fontSize = 12,
  className = '',
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);

  useEffect(() => {
    if (!svgRef.current || !value) return;

    try {
      // Clear any previous children
      svgRef.current.innerHTML = '';

      JsBarcode(svgRef.current, value.trim(), {
        format: format,
        width: width,
        height: height,
        displayValue: displayValue,
        text: value.trim(),
        font: 'monospace',
        fontSize: fontSize,
        textMargin: 2,
        margin: 2,
        background: 'transparent',
        lineColor: '#090d16',
      });
    } catch (err) {
      console.warn('Could not render barcode for value:', value, err);
      // Fallback: draw basic visual bars
      if (svgRef.current) {
        svgRef.current.innerHTML = `<text x="50%" y="50%" text-anchor="middle" dominant-baseline="middle" font-family="monospace" font-size="11" fill="#475569">${value}</text>`;
      }
    }
  }, [value, format, width, height, displayValue, fontSize]);

  if (!value) {
    return (
      <div className="text-[11px] text-slate-400 italic py-2 text-center">
        No code to generate barcode
      </div>
    );
  }

  return (
    <div className={`inline-flex flex-col items-center justify-center bg-white ${className}`}>
      <svg ref={svgRef} className="max-w-full h-auto" />
    </div>
  );
};
