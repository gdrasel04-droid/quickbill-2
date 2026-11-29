import {
  PurchaseRecord,
  RepairJob,
  ShopSettings,
} from '../types';
import {
  formatCurrency,
  formatDate,
  formatDateTime,
  getCurrencyDecimals,
  getShopCountryLabels,
} from './helpers';

export interface DueStatementEntryInput {
  id: string;
  date: string;
  description: string;
  totalAmount: number;
  paidAmount: number;
  dueAmount: number;
  statusLabel?: string;
}

/**
 * Generates a crisp 2x Retina Customer Due Invoice / Statement PNG Canvas
 * for automatic attachment to backend WhatsApp reminders.
 */
export function createDueStatementCanvas(params: {
  customerName: string;
  customerPhone: string;
  totalDue: number;
  entries: DueStatementEntryInput[];
  settings: ShopSettings;
  logoImg?: HTMLImageElement | null;
  paymentQrImg?: HTMLImageElement | null;
}): HTMLCanvasElement {
  const { customerName, customerPhone, totalDue, entries, settings, logoImg, paymentQrImg } = params;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const logicalWidth = 760;
  const rowCount = Math.max(1, Math.min(12, entries.length));
  const logicalHeight = Math.max(580, 390 + rowCount * 42 + 170);
  const scale = 2;
  canvas.width = logicalWidth * scale;
  canvas.height = logicalHeight * scale;
  ctx.scale(scale, scale);

  const countryLabels = getShopCountryLabels(settings);
  const curr = settings.currency || countryLabels.defaultCurrency;
  const decimals = getCurrencyDecimals(curr);

  // White background + top accent
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, logicalWidth, logicalHeight);
  ctx.fillStyle = '#be123c';
  ctx.fillRect(0, 0, logicalWidth, 8);

  // Header
  const leftX = 34;
  const logoSize = 52;
  if (logoImg && logoImg.complete && logoImg.naturalWidth > 0) {
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(leftX, 26, logoSize, logoSize, 8);
    ctx.clip();
    ctx.drawImage(logoImg, leftX, 26, logoSize, logoSize);
    ctx.restore();
  } else {
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.roundRect(leftX, 26, logoSize, logoSize, 8);
    ctx.fill();
  }

  let rightEdge = logicalWidth - 34;
  if (paymentQrImg && paymentQrImg.complete && paymentQrImg.naturalWidth > 0) {
    const qrSize = 56;
    const qrX = rightEdge - qrSize;
    ctx.drawImage(paymentQrImg, qrX, 24, qrSize, qrSize);
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 8.5px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText((settings.paymentQrLabel || 'Scan To Pay').trim(), qrX + qrSize / 2, 24 + qrSize + 10);
    rightEdge = qrX - 14;
  }

  ctx.textAlign = 'left';
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 19px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText((settings.shopName || 'QUICK BILL POS').toUpperCase(), leftX + logoSize + 12, 46, rightEdge - (leftX + logoSize + 190));

  ctx.fillStyle = '#475569';
  ctx.font = '11px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText(settings.address || countryLabels.defaultAddress, leftX + logoSize + 12, 64, rightEdge - (leftX + logoSize + 190));
  ctx.fillText(`Tel: ${settings.phone || '—'}`, leftX + logoSize + 12, 80);

  // Badge top-right
  ctx.fillStyle = '#ffe4e6';
  ctx.strokeStyle = '#fb7185';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.roundRect(rightEdge - 178, 26, 178, 28, 6);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#9f1239';
  ctx.font = 'bold 11px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('DUE PAYMENT STATEMENT', rightEdge - 89, 44);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#64748b';
  ctx.font = '10.5px monospace';
  ctx.fillText(`Date: ${formatDate(new Date().toISOString())}`, rightEdge, 72);

  // Divider
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(leftX, 98);
  ctx.lineTo(logicalWidth - 34, 98);
  ctx.stroke();

  // Customer & Total Due Summary Card
  ctx.fillStyle = '#fff1f2';
  ctx.strokeStyle = '#fecdd3';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.roundRect(leftX, 112, logicalWidth - 68, 72, 10);
  ctx.fill();
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.fillStyle = '#9f1239';
  ctx.font = 'bold 10px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText('CUSTOMER DETAILS:', leftX + 16, 132);
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 15px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText(customerName || 'Customer', leftX + 16, 152, 340);
  ctx.fillStyle = '#475569';
  ctx.font = '11.5px monospace';
  ctx.fillText(`Phone: ${customerPhone || 'N/A'}`, leftX + 16, 170);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#9f1239';
  ctx.font = 'bold 10px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText('TOTAL OUTSTANDING DUE:', logicalWidth - 50, 132);
  ctx.fillStyle = '#be123c';
  ctx.font = 'bold 22px monospace';
  ctx.fillText(`${curr} ${totalDue.toFixed(decimals)}`, logicalWidth - 50, 162);

  // Entries Table Header
  let tableY = 202;
  const tableW = logicalWidth - 68;
  ctx.fillStyle = '#0f172a';
  ctx.beginPath();
  ctx.roundRect(leftX, tableY, tableW, 28, 6);
  ctx.fill();

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 10px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('REF / DETAILS', leftX + 12, tableY + 18);
  ctx.fillText('DATE', leftX + 280, tableY + 18);
  ctx.textAlign = 'right';
  ctx.fillText('TOTAL', leftX + 465, tableY + 18);
  ctx.fillText('PAID', leftX + 565, tableY + 18);
  ctx.fillText('DUE', leftX + tableW - 12, tableY + 18);

  tableY += 32;
  const displayEntries = entries.slice(0, 12);
  if (displayEntries.length === 0) {
    ctx.fillStyle = '#475569';
    ctx.font = '12px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('Outstanding Account Balance Due', leftX + 12, tableY + 20);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#be123c';
    ctx.font = 'bold 12px monospace';
    ctx.fillText(formatCurrency(totalDue, curr), leftX + tableW - 12, tableY + 20);
    tableY += 42;
  } else {
    displayEntries.forEach((entry, idx) => {
      if (idx % 2 === 1) {
        ctx.fillStyle = '#f8fafc';
        ctx.fillRect(leftX, tableY, tableW, 38);
      }
      ctx.textAlign = 'left';
      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 11px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      ctx.fillText(entry.description || entry.id, leftX + 12, tableY + 16, 255);
      ctx.fillStyle = '#64748b';
      ctx.font = '9.5px monospace';
      ctx.fillText(`${entry.id}${entry.statusLabel ? ` • ${entry.statusLabel}` : ''}`, leftX + 12, tableY + 30, 255);

      ctx.fillStyle = '#334155';
      ctx.font = '10.5px monospace';
      ctx.fillText(formatDate(entry.date), leftX + 280, tableY + 22, 100);

      ctx.textAlign = 'right';
      ctx.fillText(entry.totalAmount.toFixed(decimals), leftX + 465, tableY + 22);
      ctx.fillStyle = '#047857';
      ctx.fillText(entry.paidAmount.toFixed(decimals), leftX + 565, tableY + 22);
      ctx.fillStyle = '#be123c';
      ctx.font = 'bold 11px monospace';
      ctx.fillText(entry.dueAmount.toFixed(decimals), leftX + tableW - 12, tableY + 22);

      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(leftX, tableY + 38);
      ctx.lineTo(leftX + tableW, tableY + 38);
      ctx.stroke();
      tableY += 40;
    });
  }

  // Footer note
  const footY = logicalHeight - 72;
  ctx.fillStyle = '#f8fafc';
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(leftX, footY, tableW, 46, 8);
  ctx.fill();
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 11.5px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText(
    `Please settle the due amount at ${settings.shopName}. Thank you!`,
    logicalWidth / 2,
    footY + 20
  );
  ctx.fillStyle = '#475569';
  ctx.font = '10.5px monospace';
  ctx.fillText(
    `Helpline: ${settings.phone || '—'}  |  ${settings.address || countryLabels.defaultAddress}`,
    logicalWidth / 2,
    footY + 36,
    tableW - 24
  );

  return canvas;
}

/**
 * Generates a crisp 2x Retina Customer Repair Service Ticket PNG Canvas.
 * STRICT PRIVACY: Shows ONLY customer-facing Estimated Total, Advance Paid, and Due Balance.
 * NEVER outputs internal partsCost, actualCost, serviceCharge, or profit.
 */
export function createRepairTicketCanvas(params: {
  repair: RepairJob;
  settings: ShopSettings;
  logoImg?: HTMLImageElement | null;
  paymentQrImg?: HTMLImageElement | null;
}): HTMLCanvasElement {
  const { repair, settings, logoImg, paymentQrImg } = params;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const logicalWidth = 740;
  const logicalHeight = 620;
  const scale = 2;
  canvas.width = logicalWidth * scale;
  canvas.height = logicalHeight * scale;
  ctx.scale(scale, scale);

  const countryLabels = getShopCountryLabels(settings);
  const curr = settings.currency || countryLabels.defaultCurrency;
  const decimals = getCurrencyDecimals(curr);

  const est = Number(repair.estimatedCost) || 0;
  const adv = Number(repair.advancePaid) || 0;
  const due = typeof repair.dueAmount === 'number' ? repair.dueAmount : Math.max(0, +(est - adv).toFixed(3));

  // Background + Top Accent Bar
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, logicalWidth, logicalHeight);
  ctx.fillStyle = '#ea580c';
  ctx.fillRect(0, 0, logicalWidth, 8);

  const leftX = 34;
  const logoSize = 52;
  if (logoImg && logoImg.complete && logoImg.naturalWidth > 0) {
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(leftX, 26, logoSize, logoSize, 8);
    ctx.clip();
    ctx.drawImage(logoImg, leftX, 26, logoSize, logoSize);
    ctx.restore();
  }

  let rightEdge = logicalWidth - 34;
  if (paymentQrImg && paymentQrImg.complete && paymentQrImg.naturalWidth > 0) {
    const qrSize = 56;
    const qrX = rightEdge - qrSize;
    ctx.drawImage(paymentQrImg, qrX, 24, qrSize, qrSize);
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 8.5px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText((settings.paymentQrLabel || 'Scan To Pay').trim(), qrX + qrSize / 2, 24 + qrSize + 10);
    rightEdge = qrX - 14;
  }

  ctx.textAlign = 'left';
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 19px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText((settings.shopName || 'QUICK BILL POS').toUpperCase(), leftX + logoSize + 12, 46, rightEdge - (leftX + logoSize + 190));
  ctx.fillStyle = '#475569';
  ctx.font = '11px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText(settings.address || countryLabels.defaultAddress, leftX + logoSize + 12, 64, rightEdge - (leftX + logoSize + 190));
  ctx.fillText(`Service Helpline: ${settings.phone || '—'}`, leftX + logoSize + 12, 80);

  // Ticket Badge
  ctx.fillStyle = '#ffedd5';
  ctx.strokeStyle = '#fb923c';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.roundRect(rightEdge - 178, 26, 178, 28, 6);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#9a3412';
  ctx.font = 'bold 11px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('REPAIR SERVICE TICKET', rightEdge - 89, 44);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 13px monospace';
  ctx.fillText(`TOKEN: ${repair.id}`, rightEdge, 72);
  ctx.fillStyle = '#64748b';
  ctx.font = '10.5px monospace';
  ctx.fillText(`Received: ${formatDateTime(repair.receivedDate)}`, rightEdge, 88);

  // Divider
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(leftX, 102);
  ctx.lineTo(logicalWidth - 34, 102);
  ctx.stroke();

  // Two Cards: Customer + Repair Status
  const cardW = (logicalWidth - 82) / 2;
  ctx.fillStyle = '#f8fafc';
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(leftX, 118, cardW, 76, 10);
  ctx.fill();
  ctx.stroke();

  ctx.beginPath();
  ctx.roundRect(leftX + cardW + 14, 118, cardW, 76, 10);
  ctx.fill();
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.fillStyle = '#64748b';
  ctx.font = 'bold 9.5px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText('CUSTOMER DETAILS', leftX + 14, 136);
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 14px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText(repair.customerName || 'Customer', leftX + 14, 157, cardW - 28);
  ctx.fillStyle = '#334155';
  ctx.font = '11.5px monospace';
  ctx.fillText(`Tel: ${repair.customerPhone || '—'}`, leftX + 14, 177);

  const rightCardX = leftX + cardW + 14;
  ctx.fillStyle = '#64748b';
  ctx.font = 'bold 9.5px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText('CURRENT REPAIR STATUS', rightCardX + 14, 136);
  ctx.fillStyle = repair.status === 'Ready' || repair.status === 'Delivered' ? '#047857' : '#c2410c';
  ctx.font = 'bold 16px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText((repair.status || 'Received').toUpperCase(), rightCardX + 14, 160);
  if (repair.deliveryDate) {
    ctx.fillStyle = '#475569';
    ctx.font = '10.5px monospace';
    ctx.fillText(`Est. Delivery: ${formatDate(repair.deliveryDate)}`, rightCardX + 14, 179);
  }

  // Device & Fault Card
  const boxW = logicalWidth - 68;
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.roundRect(leftX, 210, boxW, 132, 10);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#ea580c';
  ctx.font = 'bold 10px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText('DEVICE & REPORTED FAULT', leftX + 16, 232);

  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 15px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText(repair.deviceModel || 'Mobile Device', leftX + 16, 256, boxW - 32);

  ctx.fillStyle = '#334155';
  ctx.font = '11.5px monospace';
  ctx.fillText(`IMEI / Serial: ${repair.imeiOrSerial || 'Not Recorded'}`, leftX + 16, 278, boxW - 32);

  ctx.fillStyle = '#1e293b';
  ctx.font = '12px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText(`Issue: ${repair.problemDescription || 'General Service'}`, leftX + 16, 304, boxW - 32);

  if (repair.notes) {
    ctx.fillStyle = '#64748b';
    ctx.font = '11px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.fillText(`Remarks: ${repair.notes}`, leftX + 16, 326, boxW - 32);
  }

  // Customer Billing Summary Box (Estimated, Advance, Balance Due)
  ctx.fillStyle = '#fff7ed';
  ctx.strokeStyle = '#fdba74';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(leftX, 360, boxW, 146, 10);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#9a3412';
  ctx.font = 'bold 10.5px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText('SERVICE BILLING SUMMARY', leftX + 16, 384);

  const labelX = leftX + 16;
  const valX = leftX + boxW - 18;
  ctx.font = 'bold 13px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillStyle = '#1e293b';
  ctx.textAlign = 'left';
  ctx.fillText('Total Service Charge / Estimate:', labelX, 414);
  ctx.textAlign = 'right';
  ctx.font = 'bold 13px monospace';
  ctx.fillText(`${curr} ${est.toFixed(decimals)}`, valX, 414);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#047857';
  ctx.font = 'bold 13px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText('Advance Paid:', labelX, 444);
  ctx.textAlign = 'right';
  ctx.font = 'bold 13px monospace';
  ctx.fillText(`${curr} ${adv.toFixed(decimals)}`, valX, 444);

  ctx.strokeStyle = '#fed7aa';
  ctx.beginPath();
  ctx.moveTo(labelX, 458);
  ctx.lineTo(valX, 458);
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.fillStyle = due > 0.001 ? '#be123c' : '#047857';
  ctx.font = 'bold 16px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText(due > 0.001 ? 'Balance Due on Pickup:' : 'Status:', labelX, 488);
  ctx.textAlign = 'right';
  ctx.font = 'bold 17px monospace';
  ctx.fillText(due > 0.001 ? `${curr} ${due.toFixed(decimals)}` : 'FULLY PAID', valX, 488);

  // Footer
  ctx.fillStyle = '#f8fafc';
  ctx.strokeStyle = '#cbd5e1';
  ctx.beginPath();
  ctx.roundRect(leftX, 528, boxW, 60, 8);
  ctx.fill();
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 11.5px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText('Please present this Repair Ticket token when collecting your device.', logicalWidth / 2, 552);
  ctx.fillStyle = '#475569';
  ctx.font = '10.5px monospace';
  ctx.fillText(`${settings.shopName}  •  Tel: ${settings.phone || '—'}`, logicalWidth / 2, 572);

  return canvas;
}

/**
 * Generates a crisp 2x Retina Purchase Voucher PNG Canvas for Party/Supplier WhatsApp.
 */
export function createPurchaseVoucherCanvas(params: {
  purchase: PurchaseRecord;
  settings: ShopSettings;
  logoImg?: HTMLImageElement | null;
}): HTMLCanvasElement {
  const { purchase, settings, logoImg } = params;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const logicalWidth = 760;
  const items = Array.isArray(purchase.items) ? purchase.items : [];
  const logicalHeight = Math.max(600, 390 + Math.max(1, items.length) * 40 + 180);
  const scale = 2;
  canvas.width = logicalWidth * scale;
  canvas.height = logicalHeight * scale;
  ctx.scale(scale, scale);

  const countryLabels = getShopCountryLabels(settings);
  const curr = settings.currency || countryLabels.defaultCurrency;
  const decimals = getCurrencyDecimals(curr);

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, logicalWidth, logicalHeight);
  ctx.fillStyle = '#1d4ed8';
  ctx.fillRect(0, 0, logicalWidth, 8);

  const leftX = 34;
  const logoSize = 50;
  if (logoImg && logoImg.complete && logoImg.naturalWidth > 0) {
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(leftX, 26, logoSize, logoSize, 8);
    ctx.clip();
    ctx.drawImage(logoImg, leftX, 26, logoSize, logoSize);
    ctx.restore();
  }

  ctx.textAlign = 'left';
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 18px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText((settings.shopName || 'QUICK BILL POS').toUpperCase(), leftX + logoSize + 12, 46, 380);
  ctx.fillStyle = '#475569';
  ctx.font = '11px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText(settings.address || countryLabels.defaultAddress, leftX + logoSize + 12, 64, 380);
  ctx.fillText(`Tel: ${settings.phone || '—'}`, leftX + logoSize + 12, 80);

  // Right Voucher Badge
  const rightEdge = logicalWidth - 34;
  ctx.fillStyle = '#dbeafe';
  ctx.strokeStyle = '#60a5fa';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.roundRect(rightEdge - 178, 26, 178, 28, 6);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#1e3a8a';
  ctx.font = 'bold 11px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('PURCHASE VOUCHER', rightEdge - 89, 44);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 12.5px monospace';
  ctx.fillText(`#${purchase.id}`, rightEdge, 72);
  ctx.fillStyle = '#64748b';
  ctx.font = '10.5px monospace';
  ctx.fillText(formatDateTime(purchase.date), rightEdge, 88);

  // Supplier Box
  const tableW = logicalWidth - 68;
  ctx.fillStyle = '#f8fafc';
  ctx.strokeStyle = '#cbd5e1';
  ctx.beginPath();
  ctx.roundRect(leftX, 110, tableW, 68, 10);
  ctx.fill();
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.fillStyle = '#64748b';
  ctx.font = 'bold 9.5px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText('SUPPLIER / PARTY DETAILS:', leftX + 16, 129);
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 14px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText(purchase.supplierName || 'Walk-in Supplier', leftX + 16, 149, 340);
  ctx.fillStyle = '#334155';
  ctx.font = '11px monospace';
  ctx.fillText(`Phone: ${purchase.supplierPhone || '—'}`, leftX + 16, 167);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#64748b';
  ctx.font = 'bold 9.5px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText('SUPPLIER BILL REF:', rightEdge - 16, 129);
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 12.5px monospace';
  ctx.fillText(purchase.supplierInvoiceNo || purchase.billNumber || 'N/A', rightEdge - 16, 149);
  ctx.fillStyle = '#475569';
  ctx.font = '11px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText(`Method: ${purchase.paymentMethod || 'Cash'}`, rightEdge - 16, 167);

  // Table header
  let tableY = 194;
  ctx.fillStyle = '#1e3a8a';
  ctx.beginPath();
  ctx.roundRect(leftX, tableY, tableW, 28, 6);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 10px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('ITEM DESCRIPTION', leftX + 12, tableY + 18);
  ctx.textAlign = 'center';
  ctx.fillText('QTY', leftX + 430, tableY + 18);
  ctx.textAlign = 'right';
  ctx.fillText('UNIT COST', leftX + 545, tableY + 18);
  ctx.fillText('LINE TOTAL', leftX + tableW - 12, tableY + 18);

  tableY += 32;
  items.slice(0, 14).forEach((it, idx) => {
    if (idx % 2 === 1) {
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(leftX, tableY, tableW, 36);
    }
    ctx.textAlign = 'left';
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 11px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.fillText(it.productName || 'Item', leftX + 12, tableY + 16, 380);
    if (it.imeis && it.imeis.length > 0) {
      ctx.fillStyle = '#64748b';
      ctx.font = '9.5px monospace';
      ctx.fillText(`IMEI: ${it.imeis.slice(0, 3).join(', ')}${it.imeis.length > 3 ? ` +${it.imeis.length - 3}` : ''}`, leftX + 12, tableY + 30, 380);
    }

    ctx.textAlign = 'center';
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 11px monospace';
    ctx.fillText(String(it.quantity), leftX + 430, tableY + 20);

    ctx.textAlign = 'right';
    ctx.fillText((Number(it.buyPrice) || 0).toFixed(decimals), leftX + 545, tableY + 20);
    ctx.font = 'bold 11px monospace';
    ctx.fillText((Number(it.totalCost) || 0).toFixed(decimals), leftX + tableW - 12, tableY + 20);

    ctx.strokeStyle = '#e2e8f0';
    ctx.beginPath();
    ctx.moveTo(leftX, tableY + 36);
    ctx.lineTo(leftX + tableW, tableY + 36);
    ctx.stroke();
    tableY += 38;
  });

  // Summary Block
  const sumY = Math.max(tableY + 14, logicalHeight - 135);
  const sumW = 280;
  const sumX = rightEdge - sumW;
  ctx.fillStyle = '#eff6ff';
  ctx.strokeStyle = '#93c5fd';
  ctx.beginPath();
  ctx.roundRect(sumX, sumY, sumW, 96, 8);
  ctx.fill();
  ctx.stroke();

  const totalAmt = Number(purchase.totalAmount) || 0;
  const paidAmt = typeof purchase.paidAmount === 'number' ? purchase.paidAmount : totalAmt;
  const dueAmt = typeof purchase.dueAmount === 'number' ? purchase.dueAmount : Math.max(0, +(totalAmt - paidAmt).toFixed(3));

  ctx.textAlign = 'left';
  ctx.fillStyle = '#1e3a8a';
  ctx.font = 'bold 13px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText('Total Purchase:', sumX + 14, sumY + 26);
  ctx.textAlign = 'right';
  ctx.font = 'bold 14px monospace';
  ctx.fillText(`${curr} ${totalAmt.toFixed(decimals)}`, sumX + sumW - 14, sumY + 26);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#047857';
  ctx.font = 'bold 11.5px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText('Paid Amount:', sumX + 14, sumY + 52);
  ctx.textAlign = 'right';
  ctx.font = 'bold 12px monospace';
  ctx.fillText(`${curr} ${paidAmt.toFixed(decimals)}`, sumX + sumW - 14, sumY + 52);

  ctx.textAlign = 'left';
  ctx.fillStyle = dueAmt > 0.001 ? '#be123c' : '#334155';
  ctx.font = 'bold 12px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText('Balance Due:', sumX + 14, sumY + 78);
  ctx.textAlign = 'right';
  ctx.font = 'bold 12.5px monospace';
  ctx.fillText(`${curr} ${dueAmt.toFixed(decimals)}`, sumX + sumW - 14, sumY + 78);

  return canvas;
}
