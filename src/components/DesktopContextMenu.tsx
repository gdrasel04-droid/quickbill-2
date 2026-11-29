import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ClipboardPaste, Copy, CheckSquare, Scissors } from 'lucide-react';
import { detectStandaloneApp } from '../hooks/usePWAInstall';
import { Language } from '../utils/i18n';

interface DesktopContextMenuProps {
  language?: Language;
}

interface MenuState {
  visible: boolean;
  x: number;
  y: number;
  canCut: boolean;
  canCopy: boolean;
  canPaste: boolean;
  canSelectAll: boolean;
  selectedText: string;
}

const CLOSED_MENU: MenuState = {
  visible: false,
  x: 0,
  y: 0,
  canCut: false,
  canCopy: false,
  canPaste: false,
  canSelectAll: false,
  selectedText: '',
};

type EditableTarget = HTMLInputElement | HTMLTextAreaElement;

function isTextEditableInput(el: Element | null): el is EditableTarget {
  if (!el) return false;
  if (el instanceof HTMLTextAreaElement) {
    return !el.readOnly && !el.disabled;
  }
  if (el instanceof HTMLInputElement) {
    const blockedTypes = new Set([
      'button',
      'checkbox',
      'color',
      'file',
      'hidden',
      'image',
      'radio',
      'range',
      'reset',
      'submit',
    ]);
    return !el.readOnly && !el.disabled && !blockedTypes.has((el.type || 'text').toLowerCase());
  }
  return false;
}

function isAnyTextInput(el: Element | null): el is EditableTarget {
  if (!el) return false;
  if (el instanceof HTMLTextAreaElement) return !el.disabled;
  if (el instanceof HTMLInputElement) {
    const nonTextTypes = new Set([
      'button',
      'checkbox',
      'color',
      'file',
      'hidden',
      'image',
      'radio',
      'range',
      'reset',
      'submit',
    ]);
    return !el.disabled && !nonTextTypes.has((el.type || 'text').toLowerCase());
  }
  return false;
}

function applyReactInputValue(el: EditableTarget, nextValue: string, nextCaretPos?: number) {
  const proto =
    el instanceof HTMLTextAreaElement
      ? window.HTMLTextAreaElement.prototype
      : window.HTMLInputElement.prototype;
  const nativeSetter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  if (nativeSetter) {
    nativeSetter.call(el, nextValue);
  } else {
    el.value = nextValue;
  }
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));

  if (typeof nextCaretPos === 'number' && typeof el.setSelectionRange === 'function') {
    try {
      el.setSelectionRange(nextCaretPos, nextCaretPos);
    } catch {
      // input types like email/number may disallow setSelectionRange
    }
  }
}

export const DesktopContextMenu: React.FC<DesktopContextMenuProps> = ({ language = 'en' }) => {
  const [menu, setMenu] = useState<MenuState>(CLOSED_MENU);
  const [isStandaloneApp, setIsStandaloneApp] = useState<boolean>(() => detectStandaloneApp());
  const [toastHint, setToastHint] = useState<string | null>(null);

  const menuRef = useRef<HTMLDivElement>(null);
  const targetInputRef = useRef<EditableTarget | null>(null);
  const targetContentEditableRef = useRef<HTMLElement | null>(null);
  const selectionRangeRef = useRef<{ start: number; end: number } | null>(null);

  useEffect(() => {
    const syncMode = () => setIsStandaloneApp(detectStandaloneApp());
    syncMode();
    const mq =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(display-mode: standalone)')
        : null;
    mq?.addEventListener?.('change', syncMode);
    return () => {
      mq?.removeEventListener?.('change', syncMode);
    };
  }, []);

  const showQuickHint = useCallback((msg: string) => {
    setToastHint(msg);
    window.setTimeout(() => {
      setToastHint((prev) => (prev === msg ? null : prev));
    }, 2000);
  }, []);

  const closeMenu = useCallback(() => {
    setMenu(CLOSED_MENU);
  }, []);

  useEffect(() => {
    if (!isStandaloneApp) return;

    const handleContextMenu = (e: MouseEvent) => {
      e.preventDefault();

      const rawTarget =
        e.target instanceof Element
          ? e.target
          : (e.target as Node | null)?.parentElement || null;
      const editableInput = isTextEditableInput(rawTarget) ? rawTarget : null;
      const anyTextInput = isAnyTextInput(rawTarget) ? rawTarget : null;
      const contentEditableEl =
        rawTarget && rawTarget instanceof HTMLElement
          ? (rawTarget.closest('[contenteditable="true"]') as HTMLElement | null)
          : null;

      targetInputRef.current = editableInput || anyTextInput;
      targetContentEditableRef.current = contentEditableEl;

      let selectedText = '';
      if (anyTextInput) {
        let start = 0;
        let end = 0;
        try {
          start = anyTextInput.selectionStart ?? 0;
          end = anyTextInput.selectionEnd ?? 0;
        } catch {
          start = 0;
          end = 0;
        }
        selectionRangeRef.current = { start, end };
        if (end > start) {
          selectedText = anyTextInput.value.slice(start, end);
        }
      } else {
        selectionRangeRef.current = null;
        selectedText = window.getSelection()?.toString() || '';
      }

      const menuW = 190;
      const menuH = 175;
      const vw = window.innerWidth || 1024;
      const vh = window.innerHeight || 768;
      const x = Math.max(8, Math.min(e.clientX, vw - menuW - 8));
      const y = Math.max(8, Math.min(e.clientY, vh - menuH - 8));

      setMenu({
        visible: true,
        x,
        y,
        canCut: Boolean(editableInput && selectedText.length > 0),
        canCopy: selectedText.length > 0,
        canPaste: Boolean(editableInput || contentEditableEl),
        canSelectAll: Boolean(
          anyTextInput ? anyTextInput.value.length > 0 : contentEditableEl || (document.body.innerText || '').trim().length > 0
        ),
        selectedText,
      });
    };

    const handleGlobalClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        closeMenu();
      }
    };

    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeMenu();
    };

    const handleScroll = () => closeMenu();

    document.addEventListener('contextmenu', handleContextMenu, { capture: true });
    document.addEventListener('mousedown', handleGlobalClick, { capture: true });
    document.addEventListener('keydown', handleEscape);
    window.addEventListener('scroll', handleScroll, true);
    window.addEventListener('blur', closeMenu);

    return () => {
      document.removeEventListener('contextmenu', handleContextMenu, { capture: true });
      document.removeEventListener('mousedown', handleGlobalClick, { capture: true });
      document.removeEventListener('keydown', handleEscape);
      window.removeEventListener('scroll', handleScroll, true);
      window.removeEventListener('blur', closeMenu);
    };
  }, [isStandaloneApp, closeMenu]);

  const writeClipboard = async (text: string): Promise<boolean> => {
    if (!text) return false;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {
      // fallback below
    }
    try {
      const temp = document.createElement('textarea');
      temp.value = text;
      temp.style.position = 'fixed';
      temp.style.opacity = '0';
      document.body.appendChild(temp);
      temp.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(temp);
      return ok;
    } catch {
      return false;
    }
  };

  const handleCopy = async () => {
    const text = menu.selectedText;
    closeMenu();
    if (!text) return;
    await writeClipboard(text);
  };

  const handleCut = async () => {
    const input = targetInputRef.current;
    const range = selectionRangeRef.current;
    const text = menu.selectedText;
    closeMenu();
    if (!input || !isTextEditableInput(input) || !text) return;

    await writeClipboard(text);
    const val = input.value;
    const start = range ? range.start : val.length;
    const end = range ? range.end : val.length;
    const nextVal = val.slice(0, start) + val.slice(end);
    input.focus();
    applyReactInputValue(input, nextVal, start);
  };

  const handlePaste = async () => {
    const input = targetInputRef.current;
    const contentEditableEl = targetContentEditableRef.current;
    const range = selectionRangeRef.current;
    closeMenu();

    let clipText = '';
    try {
      if (navigator.clipboard && typeof navigator.clipboard.readText === 'function') {
        clipText = await navigator.clipboard.readText();
      }
    } catch {
      showQuickHint(language === 'bn' ? 'পেস্ট করতে Ctrl+V চাপুন' : 'Press Ctrl+V to paste');
      input?.focus();
      return;
    }

    if (!clipText) return;

    if (input && isTextEditableInput(input)) {
      input.focus();
      const val = input.value;
      const start = range ? Math.min(range.start, val.length) : val.length;
      const end = range ? Math.min(range.end, val.length) : val.length;
      const nextVal = val.slice(0, start) + clipText + val.slice(end);
      applyReactInputValue(input, nextVal, start + clipText.length);
      return;
    }

    if (contentEditableEl) {
      contentEditableEl.focus();
      try {
        document.execCommand('insertText', false, clipText);
      } catch {
        // ignore
      }
    }
  };

  const handleSelectAll = () => {
    const input = targetInputRef.current;
    const contentEditableEl = targetContentEditableRef.current;
    closeMenu();

    if (input) {
      input.focus();
      input.select();
      return;
    }

    const sel = window.getSelection();
    if (!sel) return;
    const range = document.createRange();
    if (contentEditableEl) {
      range.selectNodeContents(contentEditableEl);
    } else {
      range.selectNodeContents(document.body);
    }
    sel.removeAllRanges();
    sel.addRange(range);
  };

  if (!isStandaloneApp) return null;

  const isBn = language === 'bn';

  return (
    <>
      {menu.visible && (
        <div
          ref={menuRef}
          style={{ left: `${menu.x}px`, top: `${menu.y}px` }}
          className="fixed z-[200] w-48 rounded-xl bg-white/95 backdrop-blur-md border border-slate-200 shadow-2xl py-1.5 text-xs font-semibold text-slate-800 select-none animate-in fade-in zoom-in-95 duration-100"
        >
          <button
            type="button"
            disabled={!menu.canCut}
            onClick={handleCut}
            className="w-full px-3.5 py-2 flex items-center justify-between hover:bg-blue-50 hover:text-blue-700 disabled:opacity-40 disabled:pointer-events-none cursor-pointer transition-colors"
          >
            <span className="flex items-center gap-2.5">
              <Scissors className="w-3.5 h-3.5 text-slate-500" />
              <span>{isBn ? 'কাট (Cut)' : 'Cut'}</span>
            </span>
            <span className="text-[10px] font-mono text-slate-400">Ctrl+X</span>
          </button>

          <button
            type="button"
            disabled={!menu.canCopy}
            onClick={handleCopy}
            className="w-full px-3.5 py-2 flex items-center justify-between hover:bg-blue-50 hover:text-blue-700 disabled:opacity-40 disabled:pointer-events-none cursor-pointer transition-colors"
          >
            <span className="flex items-center gap-2.5">
              <Copy className="w-3.5 h-3.5 text-slate-500" />
              <span>{isBn ? 'কপি (Copy)' : 'Copy'}</span>
            </span>
            <span className="text-[10px] font-mono text-slate-400">Ctrl+C</span>
          </button>

          <button
            type="button"
            disabled={!menu.canPaste}
            onClick={handlePaste}
            className="w-full px-3.5 py-2 flex items-center justify-between hover:bg-blue-50 hover:text-blue-700 disabled:opacity-40 disabled:pointer-events-none cursor-pointer transition-colors"
          >
            <span className="flex items-center gap-2.5">
              <ClipboardPaste className="w-3.5 h-3.5 text-slate-500" />
              <span>{isBn ? 'পেস্ট (Paste)' : 'Paste'}</span>
            </span>
            <span className="text-[10px] font-mono text-slate-400">Ctrl+V</span>
          </button>

          <div className="my-1 border-t border-slate-100" />

          <button
            type="button"
            disabled={!menu.canSelectAll}
            onClick={handleSelectAll}
            className="w-full px-3.5 py-2 flex items-center justify-between hover:bg-blue-50 hover:text-blue-700 disabled:opacity-40 disabled:pointer-events-none cursor-pointer transition-colors"
          >
            <span className="flex items-center gap-2.5">
              <CheckSquare className="w-3.5 h-3.5 text-slate-500" />
              <span>{isBn ? 'সব সিলেক্ট (Select All)' : 'Select All'}</span>
            </span>
            <span className="text-[10px] font-mono text-slate-400">Ctrl+A</span>
          </button>
        </div>
      )}

      {toastHint && (
        <div className="fixed bottom-4 right-4 z-[210] px-3.5 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold shadow-xl border border-slate-700">
          {toastHint}
        </div>
      )}
    </>
  );
};
