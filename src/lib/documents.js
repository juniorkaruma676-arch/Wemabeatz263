import { jsPDF } from 'jspdf';
import { date, money } from './format.js';

async function imageData(url) {
  const response = await fetch(url, { cache: 'force-cache' });
  if (!response.ok) throw new Error('Brand artwork could not be loaded for this document.');
  const blob = await response.blob();
  const canvas = document.createElement('canvas');
  let width = 0;
  let height = 0;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not prepare the WEMABEATZ logo for the PDF.');

  // Prefer createImageBitmap, but keep an Image/object-URL fallback for Safari
  // versions where createImageBitmap is missing or does not decode WebP.
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(blob);
      width = bitmap.width; height = bitmap.height;
      canvas.width = width; canvas.height = height;
      ctx.drawImage(bitmap, 0, 0);
      bitmap.close?.();
      return canvas.toDataURL('image/png');
    } catch (error) {
      console.warn('[WEMABEATZ] createImageBitmap fallback:', error);
    }
  }
  const objectUrl = URL.createObjectURL(blob);
  try {
    const image = new Image();
    await new Promise((resolve, reject) => {
      image.onload = resolve;
      image.onerror = () => reject(new Error('WEMABEATZ artwork could not be decoded.'));
      image.src = objectUrl;
    });
    width = image.naturalWidth; height = image.naturalHeight;
    if (!width || !height) throw new Error('WEMABEATZ artwork has no usable dimensions.');
    canvas.width = width; canvas.height = height;
    ctx.drawImage(image, 0, 0);
    return canvas.toDataURL('image/png');
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function addWrapped(doc, text, x, y, width, lineHeight = 6) {
  const lines = doc.splitTextToSize(String(text ?? ''), width);
  doc.text(lines, x, y);
  return y + lines.length * lineHeight;
}

export async function downloadPurchaseTicket(order) {
  const approved = order?.status === 'approved' || ['APPROVED','COMPLETED'].includes(order?.workflow_status);
  const ticketCode = order?.receipt_number || order?.ticket_code;
  if (!approved || order?.payment_verification_status !== 'VERIFIED' || !ticketCode) {
    throw new Error('A receipt is available only after server-side payment verification and order approval.');
  }
  const doc = new jsPDF({ unit: 'mm', format: 'a5' });
  const logo = await imageData('/assets/brand-logo.webp');
  doc.setFillColor(8, 8, 7); doc.rect(0, 0, 148, 210, 'F');
  doc.addImage(logo, 'PNG', 12, 10, 29, 29);
  doc.setTextColor(242, 236, 220); doc.setFont('helvetica', 'bold'); doc.setFontSize(19); doc.text('WEMABEATZ', 47, 22);
  doc.setTextColor(216, 173, 85); doc.setFontSize(8); doc.text('BEATS THAT HIT DIFFERENT', 47, 28);
  doc.setDrawColor(216, 173, 85); doc.line(12, 44, 136, 44);
  doc.setTextColor(82, 213, 138); doc.setFontSize(13); doc.text('PAYMENT CONFIRMED', 12, 57);
  doc.setTextColor(242, 236, 220); doc.setFontSize(8); doc.setFont('helvetica', 'normal'); doc.text('OFFICIAL PURCHASE TICKET', 12, 64);
  doc.setFont('courier', 'bold'); doc.setTextColor(240, 209, 140); doc.setFontSize(14); doc.text(ticketCode, 12, 77);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(210, 205, 194);
  let y = 91;
  const rows = [
    ['Customer', order.customer_name || 'Verified customer'],
    ['Order reference', order.order_code],
    ['Date issued', date(order.approved_at || order.paid_at || order.created_at)],
    ['Payment reference', order.payment_reference || 'Recorded in account'],
    ['Payment method', order.payment_method || '—'],
    ['Total', money(order.total_cents)]
  ];
  for (const [label, value] of rows) {
    doc.setTextColor(151, 145, 133); doc.text(label.toUpperCase(), 12, y);
    doc.setTextColor(242, 236, 220); doc.text(String(value).slice(0, 52), 72, y);
    y += 12;
  }
  doc.setDrawColor(216, 173, 85); doc.line(12, y, 136, y); y += 10;
  doc.setFont('helvetica', 'bold'); doc.setTextColor(240, 209, 140); doc.text('PURCHASED PRODUCTIONS', 12, y); y += 8;
  doc.setFont('helvetica', 'normal'); doc.setTextColor(222, 217, 207);
  for (const item of order.items || []) {
    const lines = doc.splitTextToSize(`${item.title} — ${item.license_name}`, 120);
    const blockHeight = lines.length * 5 + 3;
    if (y + blockHeight > 184) { doc.addPage(); doc.setFillColor(8,8,7); doc.rect(0,0,148,210,'F'); y = 20; }
    doc.text(lines, 12, y); y += blockHeight;
  }
  if (y > 184) { doc.addPage(); doc.setFillColor(8,8,7); doc.rect(0,0,148,210,'F'); y = 20; }
  doc.setFontSize(7); doc.setTextColor(145, 139, 128);
  doc.text('Keep this ticket with your licence agreement. It is a purchase record, not a payment-card or wallet credential.', 12, Math.max(y + 4, 194), { maxWidth: 124 });
  doc.save(`${ticketCode}-WEMABEATZ-ticket.pdf`);
}

export async function downloadLicenceAgreement(licence) {
  const approved = licence?.order?.status === 'approved' || ['APPROVED','COMPLETED'].includes(licence?.order?.workflow_status);
  const ticketCode = licence?.order?.receipt_number || licence?.order?.ticket_code;
  if (!approved || licence?.order?.payment_verification_status !== 'VERIFIED' || !ticketCode || !licence?.terms_snapshot) {
    throw new Error('A licence agreement is available only after server-side payment verification and order approval.');
  }
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const logo = await imageData('/assets/brand-logo.webp');
  doc.addImage(logo, 'PNG', 16, 12, 23, 23);
  doc.setTextColor(18, 18, 16); doc.setFont('times', 'bold'); doc.setFontSize(18); doc.text('WEMABEATZ LICENCE AGREEMENT', 45, 22);
  doc.setFont('times', 'normal'); doc.setFontSize(9); doc.text('BEATS THAT HIT DIFFERENT · Mhangura, Zimbabwe', 45, 29);
  doc.setDrawColor(170, 130, 50); doc.line(16, 40, 194, 40);
  let y = 51;
  doc.setFont('times', 'bold'); doc.setFontSize(12); doc.text('PURCHASE AND LICENCE RECORD', 16, y); y += 9;
  doc.setFont('times', 'normal'); doc.setFontSize(10);
  const summary = [
    `Receipt: ${ticketCode}`,
    `Order: ${licence.order.order_code}`,
    `Beat: ${licence.beat_title}`,
    `Licence: ${licence.license_name} (version ${licence.terms_version})`,
    `Licensee: ${licence.buyer_name}`,
    `Purchase date: ${date(licence.signed_at)}`,
    `Amount paid: ${money(licence.price_cents)}`
  ];
  for (const line of summary) { y = addWrapped(doc, line, 16, y, 178, 6) + 2; }
  y += 5; doc.setFont('times', 'bold'); doc.setFontSize(12); doc.text('LICENCE TERMS ACCEPTED', 16, y); y += 9;
  doc.setFont('times', 'normal'); doc.setFontSize(10);
  const termsLines = doc.splitTextToSize(String(licence.terms_snapshot || ''), 178);
  doc.setFont('times', 'normal'); doc.setFontSize(10);
  for (const line of termsLines) {
    if (y > 266) { doc.addPage(); y = 20; }
    doc.text(line, 16, y); y += 5.4;
  }
  y += 8;
  if (y > 252) { doc.addPage(); y = 24; }
  doc.setFont('times', 'bold'); doc.text('ELECTRONIC SIGNATURES', 16, y); y += 10;
  doc.setFont('times', 'italic'); doc.text(licence.buyer_signature_name || licence.buyer_name, 16, y); doc.line(16, y + 2, 90, y + 2);
  doc.setFont('times', 'normal'); doc.setFontSize(8); doc.text('Buyer / licensee electronic signature', 16, y + 8);
  doc.setFont('times', 'italic'); doc.setFontSize(14); doc.text(licence.seller_signature_name || 'Prod. WemaBeatz', 112, y); doc.line(112, y + 2, 194, y + 2);
  doc.setFont('times', 'normal'); doc.setFontSize(8); doc.text('Producer electronic signatory', 112, y + 8);
  if (y > 266) { doc.addPage(); y = 22; }
  doc.setFontSize(8); doc.setTextColor(110, 105, 98); doc.text('This document records the specific licence version accepted for the paid order above. It does not alter rights that are not expressly granted in the licence terms.', 16, Math.max(y + 18, 278), { maxWidth: 178 });
  doc.save(`${ticketCode}-WEMABEATZ-licence.pdf`);
}
