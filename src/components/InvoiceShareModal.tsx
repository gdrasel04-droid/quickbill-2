import React, { useState } from 'react';
import {
  Check,
  Copy,
  Download,
  FileText,
  Mail,
  MessageCircle,
  Send,
  Share2,
  Smartphone,
  X,
} from 'lucide-react';
import { Invoice, ShopSettings } from '../types';
import { formatCurrency } from '../utils/helpers';
import { Language } from '../utils/i18n';
import {
  GeneratedInvoicePdf,
  buildInvoiceEmailSubject,
  canNativeSharePdfFile,
  getShareChannelLinks,
  triggerBlobDownload,
} from '../utils/invoicePdfShare';
import { useBodyScrollLock } from '../utils/scrollLock';

interface InvoiceShareModalProps {
  invoice: Invoice;
  settings: ShopSettings;
  pdf: GeneratedInvoicePdf;
  onClose: () => void;
  language?: Language;
}

export const InvoiceShareModal: React.FC<InvoiceShareModalProps> = ({
  invoice,
  settings,
  pdf,
  onClose,
  language = 'en',
}) => {
  const isBn = language === 'bn';
  useBodyScrollLock(true);

  const [copiedText, setCopiedText] = useState(false);
  const [downloadedNotice, setDownloadedNotice] = useState(false);

  const links = getShareChannelLinks(invoice, settings, pdf.summaryText);
  const supportsNative = canNativeSharePdfFile(pdf.file);

  const handleDownloadPdf = () => {
    triggerBlobDownload(pdf.blob, pdf.filename);
    setDownloadedNotice(true);
    setTimeout(() => setDownloadedNotice(false), 3500);
  };

  const handleCopySummary = async () => {
    try {
      await navigator.clipboard.writeText(pdf.summaryText);
      setCopiedText(true);
      setTimeout(() => setCopiedText(false), 2500);
    } catch {
      // Clipboard blocked
    }
  };

  const handleNativeShareAgain = async () => {
    if (!supportsNative) return;
    try {
      await navigator.share({
        files: [pdf.file],
        title: buildInvoiceEmailSubject(invoice, settings),
        text: pdf.summaryText,
      });
    } catch {
      // Ignore abort/cancel
    }
  };

  const handleAppAttachPrepare = async () => {
    triggerBlobDownload(pdf.blob, pdf.filename);
    try {
      await navigator.clipboard.writeText(pdf.summaryText);
      setCopiedText(true);
      setTimeout(() => setCopiedText(false), 2500);
    } catch {
      // Clipboard optional
    }
    setDownloadedNotice(true);
    setTimeout(() => setDownloadedNotice(false), 3500);
  };

  return (
    <div
      className="fixed inset-0 z-[95] bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl border border-slate-200 overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="px-4 py-3.5 bg-slate-900 text-white flex items-center justify-between border-b border-slate-800">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-2 rounded-xl bg-blue-600/30 border border-blue-400/40 text-blue-300 shrink-0">
              <Share2 className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="font-bold text-sm text-white truncate">
                {isBn ? 'ইনভয়েস PDF শেয়ার করুন' : 'Share Invoice PDF'}
              </h3>
              <p className="text-[11px] text-slate-300 font-mono truncate">
                #{invoice.id} • {formatCurrency(invoice.total, settings.currency)}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
            aria-label="Close share dialog"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3.5">
          {/* PDF File Ready Strip */}
          <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-50 border border-slate-200">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="p-2 rounded-lg bg-rose-100 text-rose-700 shrink-0">
                <FileText className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-bold text-slate-900 truncate">{pdf.filename}</p>
                <p className="text-[11px] text-slate-500 tabular-nums">
                  A4 PDF · {pdf.sizeKb} KB · {invoice.customerName || 'Walk-in Customer'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleDownloadPdf}
              className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors"
            >
              {downloadedNotice ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                  <span>{isBn ? 'ডাউনলোড হয়েছে' : 'Saved'}</span>
                </>
              ) : (
                <>
                  <Download className="w-3.5 h-3.5" />
                  <span>{isBn ? 'PDF সেভ' : 'Save PDF'}</span>
                </>
              )}
            </button>
          </div>

          {/* Native OS Share Button if supported */}
          {supportsNative && (
            <button
              type="button"
              onClick={handleNativeShareAgain}
              className="w-full py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-sm cursor-pointer transition-colors"
            >
              <Smartphone className="w-4 h-4" />
              <span>
                {isBn
                  ? 'ফোনের Share মেনু খুলুন (WhatsApp, IMO, Telegram, Email)'
                  : 'Open System Share Sheet (WhatsApp, IMO, Telegram, Email)'}
              </span>
            </button>
          )}

          {/* Instructional tip for Desktop browsers */}
          <p className="text-[11px] text-slate-600 leading-relaxed bg-blue-50/70 border border-blue-200/80 rounded-xl px-3 py-2">
            {isBn
              ? 'PDF ফাইলটি সেভ হয়েছে। নিচের যেকোনো অ্যাপে ক্লিক করে সরাসরি শেয়ার করুন এবং ডাউনলোড করা PDF ফাইলটি অ্যাটাচ করে দিন।'
              : 'PDF is ready! Click any app below to open it directly, then attach the saved PDF file into the chat or email.'}
          </p>

          {/* Direct App Share Channels */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            <a
              href={links.whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={handleAppAttachPrepare}
              className="flex flex-col items-center justify-center gap-1.5 p-3 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-900 font-bold text-xs transition-colors cursor-pointer"
            >
              <MessageCircle className="w-5 h-5 text-emerald-600" />
              <span>WhatsApp</span>
            </a>

            <a
              href={links.telegramUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={handleAppAttachPrepare}
              className="flex flex-col items-center justify-center gap-1.5 p-3 rounded-xl bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-900 font-bold text-xs transition-colors cursor-pointer"
            >
              <Send className="w-5 h-5 text-sky-600" />
              <span>Telegram</span>
            </a>

            <a
              href={links.emailUrl}
              onClick={handleAppAttachPrepare}
              className="flex flex-col items-center justify-center gap-1.5 p-3 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-900 font-bold text-xs transition-colors cursor-pointer"
            >
              <Mail className="w-5 h-5 text-amber-600" />
              <span>Email</span>
            </a>

            <a
              href={links.messengerUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={handleAppAttachPrepare}
              className="flex flex-col items-center justify-center gap-1.5 p-3 rounded-xl bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-900 font-bold text-xs transition-colors cursor-pointer"
            >
              <MessageCircle className="w-5 h-5 text-indigo-600" />
              <span>Messenger</span>
            </a>

            <button
              type="button"
              onClick={handleAppAttachPrepare}
              className="flex flex-col items-center justify-center gap-1.5 p-3 rounded-xl bg-teal-50 hover:bg-teal-100 border border-teal-200 text-teal-900 font-bold text-xs transition-colors cursor-pointer"
              title={isBn ? 'IMO-তে পাঠাতে PDF ডাউনলোড ও টেক্সট কপি করুন' : 'Download PDF & copy text to send in IMO'}
            >
              <Smartphone className="w-5 h-5 text-teal-600" />
              <span>IMO (PDF)</span>
            </button>

            <button
              type="button"
              onClick={handleCopySummary}
              className="flex flex-col items-center justify-center gap-1.5 p-3 rounded-xl bg-slate-100 hover:bg-slate-200 border border-slate-200 text-slate-800 font-bold text-xs transition-colors cursor-pointer"
            >
              {copiedText ? (
                <>
                  <Check className="w-5 h-5 text-emerald-600" />
                  <span className="text-emerald-700">{isBn ? 'কপি হয়েছে!' : 'Copied!'}</span>
                </>
              ) : (
                <>
                  <Copy className="w-5 h-5 text-slate-600" />
                  <span>{isBn ? 'তথ্য কপি' : 'Copy Text'}</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
