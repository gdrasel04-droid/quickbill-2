import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Camera,
  X,
  FlipHorizontal,
  Zap,
  ZapOff,
  AlertCircle,
  CheckCircle2,
  RefreshCw,
  Upload,
  Keyboard,
  ShieldAlert,
  Sparkles,
  Focus,
  ZoomIn,
  Image as ImageIcon,
} from 'lucide-react';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';
import { Language } from '../utils/i18n';

interface CameraBarcodeScannerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onScanSuccess: (scannedText: string) => void;
  title?: string;
  subtitle?: string;
  autoCloseOnSuccess?: boolean;
  language?: Language;
}

const SUPPORTED_FORMATS = [
  Html5QrcodeSupportedFormats.CODE_128,
  Html5QrcodeSupportedFormats.CODE_39,
  Html5QrcodeSupportedFormats.EAN_13,
  Html5QrcodeSupportedFormats.EAN_8,
  Html5QrcodeSupportedFormats.UPC_A,
  Html5QrcodeSupportedFormats.UPC_E,
  Html5QrcodeSupportedFormats.QR_CODE,
  Html5QrcodeSupportedFormats.DATA_MATRIX,
  Html5QrcodeSupportedFormats.ITF,
  Html5QrcodeSupportedFormats.CODABAR,
];

const NATIVE_BARCODE_FORMATS = [
  'code_128',
  'code_39',
  'ean_13',
  'ean_8',
  'upc_a',
  'upc_e',
  'qr_code',
  'data_matrix',
  'itf',
  'codabar',
];

const createFileFromCanvas = (canvas: HTMLCanvasElement, filename: string): Promise<File | null> =>
  new Promise((resolve) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          resolve(null);
          return;
        }
        resolve(new File([blob], filename, { type: 'image/png' }));
      },
      'image/png',
      0.95
    );
  });

const loadImageElementFromFile = (file: File): Promise<HTMLImageElement> =>
  new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = (err) => {
      URL.revokeObjectURL(url);
      reject(err);
    };
    img.src = url;
  });

export const CameraBarcodeScannerModal: React.FC<CameraBarcodeScannerModalProps> = ({
  isOpen,
  onClose,
  onScanSuccess,
  title,
  subtitle,
  autoCloseOnSuccess = true,
  language = 'en',
}) => {
  const isBn = language === 'bn';
  const displayTitle =
    title ||
    (isBn
      ? 'মোবাইল ক্যামেরা বারকোড স্ক্যানার (iPhone & Android)'
      : 'Mobile Camera Barcode Scanner (iPhone & Android)');
  const displaySubtitle =
    subtitle ||
    (isBn
      ? 'বারকোড বা ১৫ ডিজিটের IMEI স্টিকারের সামনে ক্যামেরা ধরুন'
      : 'Point camera at product barcode or 15-digit IMEI');
  const [activeTab, setActiveTab] = useState<'camera' | 'upload' | 'manual'>('camera');
  const [cameras, setCameras] = useState<{ id: string; label: string }[]>([]);
  const [selectedCameraId, setSelectedCameraId] = useState<string>('');
  const [cameraState, setCameraState] = useState<'requesting' | 'streaming' | 'denied' | 'error'>('requesting');
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [lastScannedCode, setLastScannedCode] = useState<string | null>(null);
  const [torchEnabled, setTorchEnabled] = useState(false);
  const [hasTorch, setHasTorch] = useState(false);
  const [zoomRange, setZoomRange] = useState<{ min: number; max: number; step: number } | null>(null);
  const [zoomValue, setZoomValue] = useState<number>(1);
  const [hasFocusControl, setHasFocusControl] = useState(false);
  const [isRefocusing, setIsRefocusing] = useState(false);
  const [continuousMode, setContinuousMode] = useState(!autoCloseOnSuccess);

  // Manual input state
  const [manualCode, setManualCode] = useState('');

  // Image upload state
  const [isProcessingFile, setIsProcessingFile] = useState(false);
  const [fileError, setFileError] = useState('');
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const cameraCaptureInputRef = useRef<HTMLInputElement | null>(null);

  const scannerRef = useRef<Html5Qrcode | null>(null);
  const scannerContainerId = 'bulbul-camera-scanner-viewport';
  const tempFileContainerId = 'bulbul-temp-scanner-file';
  const isStoppingRef = useRef(false);
  const scanLockRef = useRef(false);
  const nativeDetectLoopRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const activeStartTokenRef = useRef<number>(0);

  // Clean up shared AudioContext on unmount
  useEffect(() => {
    return () => {
      if (audioCtxRef.current) {
        try {
          void audioCtxRef.current.close();
        } catch {
          // ignore
        }
        audioCtxRef.current = null;
      }
    };
  }, []);

  // Reused Web Audio beep (avoids exhausting iOS Safari AudioContext limit)
  const playScanBeep = () => {
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;
      if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') {
        audioCtxRef.current = new AudioCtx();
      }
      const audioCtx = audioCtxRef.current;
      if (audioCtx.state === 'suspended') {
        void audioCtx.resume().catch(() => {});
      }
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1400, audioCtx.currentTime);
      gain.gain.setValueAtTime(0.25, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + 0.12);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start();
      osc.stop(audioCtx.currentTime + 0.13);
    } catch {
      // Audio context might be restricted
    }
  };

  // Clean and extract IMEI or Barcode from scan result
  const cleanScannedText = (raw: string): string => {
    if (!raw) return '';
    const trimmed = raw.trim();

    // Check if it's a URL with IMEI query parameter
    try {
      if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
        const url = new URL(trimmed);
        const imeiParam = url.searchParams.get('imei') || url.searchParams.get('sn') || url.searchParams.get('code');
        if (imeiParam) return imeiParam.trim();
      }
    } catch {
      // Not a URL
    }

    // Check if text has "IMEI: 35..." or "IMEI1: 35..."
    const imeiMatch = trimmed.match(/(?:IMEI(?:\s*1|\s*2)?[:=\s]+)?(\d{15})/i);
    if (imeiMatch && imeiMatch[1]) {
      return imeiMatch[1];
    }

    return trimmed;
  };

  // Reset hardware track capabilities state
  const resetCameraHardwareState = useCallback(() => {
    setTorchEnabled(false);
    setHasTorch(false);
    setZoomRange(null);
    setZoomValue(1);
    setHasFocusControl(false);
    setIsRefocusing(false);
  }, []);

  // Stop scanner helper
  const stopScannerSafely = useCallback(async () => {
    if (nativeDetectLoopRef.current) {
      clearInterval(nativeDetectLoopRef.current);
      nativeDetectLoopRef.current = null;
    }

    if (scannerRef.current) {
      isStoppingRef.current = true;
      try {
        if (scannerRef.current.isScanning) {
          await scannerRef.current.stop();
        }
        scannerRef.current.clear();
      } catch (err) {
        console.warn('Error stopping scanner:', err);
      } finally {
        isStoppingRef.current = false;
        scannerRef.current = null;
      }
    }
    resetCameraHardwareState();
  }, [resetCameraHardwareState]);

  const handleDetectedCode = useCallback(
    (decodedText: string) => {
      if (scanLockRef.current) return;
      const cleaned = cleanScannedText(decodedText);
      if (!cleaned) return;

      scanLockRef.current = true;

      // Haptic vibration on mobile
      try {
        if (navigator.vibrate) {
          navigator.vibrate([50, 40, 80]);
        }
      } catch {
        // Ignore vibration error
      }

      playScanBeep();
      setLastScannedCode(cleaned);

      // Deliver scanned text to parent (e.g. POS or NewSale)
      onScanSuccess(cleaned);

      if (!continuousMode) {
        setTimeout(async () => {
          await stopScannerSafely();
          onClose();
        }, 420);
      } else {
        setTimeout(() => {
          scanLockRef.current = false;
        }, 1250);
      }
    },
    [continuousMode, onClose, onScanSuccess, stopScannerSafely]
  );

  // Supplementary native BarcodeDetector loop (iOS 17+ Safari & Android Chrome)
  const setupNativeBarcodeDetector = useCallback(() => {
    if (typeof window === 'undefined' || !('BarcodeDetector' in window)) {
      return;
    }

    if (nativeDetectLoopRef.current) {
      clearInterval(nativeDetectLoopRef.current);
      nativeDetectLoopRef.current = null;
    }

    try {
      const barcodeDetector = new (window as any).BarcodeDetector({
        formats: NATIVE_BARCODE_FORMATS,
      });

      nativeDetectLoopRef.current = window.setInterval(async () => {
        if (scanLockRef.current || isStoppingRef.current) return;

        const videoEl = document.querySelector(
          `#${scannerContainerId} video`
        ) as HTMLVideoElement | null;

        if (videoEl && videoEl.readyState >= 2 && !videoEl.paused && videoEl.videoWidth > 0) {
          try {
            if (!videoEl.hasAttribute('playsinline')) {
              videoEl.setAttribute('playsinline', 'true');
              videoEl.setAttribute('webkit-playsinline', 'true');
              videoEl.setAttribute('muted', 'true');
            }

            const barcodes = await barcodeDetector.detect(videoEl);
            if (barcodes && barcodes.length > 0 && barcodes[0].rawValue) {
              handleDetectedCode(barcodes[0].rawValue);
            }
          } catch {
            // Ignore single-frame detection errors
          }
        }
      }, 80);
    } catch (e) {
      console.warn('Native BarcodeDetector init failed:', e);
    }
  }, [handleDetectedCode]);

  // Enumerate cameras AFTER stream permission is granted (avoids empty labels on iOS & double prompts)
  const refreshAvailableCameras = useCallback(async (scanner?: Html5Qrcode | null) => {
    try {
      let mapped: { id: string; label: string }[] = [];
      if (navigator.mediaDevices?.enumerateDevices) {
        const mediaDevices = await navigator.mediaDevices.enumerateDevices();
        const videoInputs = mediaDevices.filter((d) => d.kind === 'videoinput');
        mapped = videoInputs.map((d, idx) => ({
          id: d.deviceId,
          label: d.label || `Camera ${idx + 1}`,
        }));
      }
      if (mapped.length === 0) {
        const devices = await Html5Qrcode.getCameras();
        mapped = (devices || []).map((d, idx) => ({
          id: d.id,
          label: d.label || `Camera ${idx + 1}`,
        }));
      }

      if (mapped.length > 0) {
        // Order rear/back main lens first, avoiding front & secondary ultra-wide if possible
        const scoreCamera = (label: string): number => {
          const l = label.toLowerCase();
          if (l.includes('front') || l.includes('user') || l.includes('facetime')) return 100;
          if (l.includes('ultra') || l.includes('macro') || l.includes('depth')) return 50;
          if (l.includes('back') || l.includes('rear') || l.includes('environment')) {
            if (l.includes('main') || l.includes('wide') || l.includes('camera 0') || l.includes('0,')) {
              return 1;
            }
            return 5;
          }
          return 25;
        };
        const sorted = [...mapped].sort((a, b) => scoreCamera(a.label) - scoreCamera(b.label));
        setCameras(sorted);

        // Sync selectedCameraId from running track settings if available
        try {
          const settings = scanner?.getRunningTrackSettings?.();
          if (settings?.deviceId) {
            setSelectedCameraId(settings.deviceId);
          }
        } catch {
          // ignore
        }
        return sorted;
      }
    } catch (camErr) {
      console.warn('Post-stream camera enumeration warning:', camErr);
    }
    return [];
  }, []);

  // Configure hardware controls (continuous autofocus, torch, zoom) on active video track
  const inspectAndApplyTrackCapabilities = useCallback(async (scanner: Html5Qrcode) => {
    try {
      const capabilities: any = scanner.getRunningTrackCapabilities?.();
      if (!capabilities) return;

      if (capabilities.torch) {
        setHasTorch(true);
      }

      if (capabilities.zoom && typeof capabilities.zoom.max === 'number' && capabilities.zoom.max > 1) {
        const minZ = typeof capabilities.zoom.min === 'number' ? capabilities.zoom.min : 1;
        const maxZ = Math.min(capabilities.zoom.max, 4);
        const stepZ = typeof capabilities.zoom.step === 'number' && capabilities.zoom.step > 0 ? capabilities.zoom.step : 0.1;
        setZoomRange({ min: minZ, max: maxZ, step: stepZ });
        try {
          const settings: any = scanner.getRunningTrackSettings?.();
          if (typeof settings?.zoom === 'number') {
            setZoomValue(settings.zoom);
          } else {
            setZoomValue(minZ);
          }
        } catch {
          setZoomValue(minZ);
        }
      }

      const focusModes: string[] = Array.isArray(capabilities.focusMode) ? capabilities.focusMode : [];
      if (focusModes.includes('continuous') || focusModes.includes('single-shot')) {
        setHasFocusControl(true);
      }
      if (focusModes.includes('continuous')) {
        try {
          await scanner.applyVideoConstraints({
            advanced: [{ focusMode: 'continuous' } as any],
          });
        } catch {
          // Not all mobile drivers accept continuous focusMode via constraints
        }
      }
    } catch {
      // Capabilities check optional across browsers
    }
  }, []);

  // Start Camera with stream-first priority (single prompt, portrait-safe constraints)
  const startScanner = useCallback(
    async (cameraIdToUse?: string) => {
      if (!isOpen || activeTab !== 'camera') return;

      const startToken = ++activeStartTokenRef.current;
      setCameraState('requesting');
      setErrorMessage('');
      setLastScannedCode(null);
      scanLockRef.current = false;

      try {
        await stopScannerSafely();
        if (startToken !== activeStartTokenRef.current) return;

        const scanner = new Html5Qrcode(scannerContainerId, {
          formatsToSupport: SUPPORTED_FORMATS,
          experimentalFeatures: {
            useBarCodeDetectorIfSupported: true,
          },
          verbose: false,
        });

        scannerRef.current = scanner;

        // Portrait-friendly & responsive scan config without rigid aspectRatio / min resolution locks
        const baseConfig = {
          fps: 18,
          qrbox: (viewfinderWidth: number, viewfinderHeight: number) => {
            const width = Math.max(180, Math.min(Math.floor(viewfinderWidth * 0.9), 360));
            const height = Math.max(115, Math.min(Math.floor(viewfinderHeight * 0.52), 185));
            return { width, height };
          },
        };

        const rearPreferredConfig = {
          ...baseConfig,
          videoConstraints: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
        };

        let started = false;

        // Strategy 1: Explicit user-switched camera deviceId (when switching lenses)
        if (cameraIdToUse) {
          try {
            await scanner.start(
              { deviceId: { exact: cameraIdToUse } },
              {
                ...baseConfig,
                videoConstraints: {
                  deviceId: { exact: cameraIdToUse },
                  width: { ideal: 1280 },
                  height: { ideal: 720 },
                },
              },
              handleDetectedCode,
              () => {}
            );
            setSelectedCameraId(cameraIdToUse);
            started = true;
          } catch (e1) {
            console.warn('Strategy 1 (exact deviceId) failed, trying loose:', e1);
            try {
              await scanner.start(
                { deviceId: cameraIdToUse },
                baseConfig,
                handleDetectedCode,
                () => {}
              );
              setSelectedCameraId(cameraIdToUse);
              started = true;
            } catch (e1b) {
              console.warn('Strategy 1b failed:', e1b);
            }
          }
        }

        // Strategy 2: Start rear camera stream FIRST using ideal environment facingMode (no double permission prompt!)
        if (!started) {
          try {
            await scanner.start(
              { facingMode: { ideal: 'environment' } },
              rearPreferredConfig,
              handleDetectedCode,
              () => {}
            );
            started = true;
          } catch (e2) {
            console.warn('Strategy 2 (ideal environment + 720p) failed:', e2);
          }
        }

        // Strategy 3: Minimal environment constraint without resolution hints (safest for older mobile WebViews)
        if (!started) {
          try {
            await scanner.start(
              { facingMode: 'environment' },
              baseConfig,
              handleDetectedCode,
              () => {}
            );
            started = true;
          } catch (e3) {
            console.warn('Strategy 3 (bare environment) failed:', e3);
          }
        }

        // Strategy 4: Fallback to device enumeration (now safe since user already interacted / responded)
        if (!started) {
          const fallbackCams = await refreshAvailableCameras(null);
          if (fallbackCams.length > 0) {
            try {
              await scanner.start(
                { deviceId: fallbackCams[0].id },
                baseConfig,
                handleDetectedCode,
                () => {}
              );
              setSelectedCameraId(fallbackCams[0].id);
              started = true;
            } catch (e4) {
              console.warn('Strategy 4 (enumerated camera) failed:', e4);
            }
          }
        }

        // Strategy 5: Last-resort fallback to front/user webcam (laptops / tablets with single camera)
        if (!started) {
          try {
            await scanner.start(
              { facingMode: 'user' },
              baseConfig,
              handleDetectedCode,
              () => {}
            );
            started = true;
          } catch (e5) {
            console.warn('Strategy 5 (user camera) failed:', e5);
          }
        }

        if (startToken !== activeStartTokenRef.current) {
          await stopScannerSafely();
          return;
        }

        if (started) {
          setCameraState('streaming');

          // Ensure video element attributes work reliably on iOS Safari
          setTimeout(() => {
            if (startToken !== activeStartTokenRef.current) return;
            const videoEl = document.querySelector(
              `#${scannerContainerId} video`
            ) as HTMLVideoElement | null;
            if (videoEl) {
              videoEl.setAttribute('playsinline', 'true');
              videoEl.setAttribute('webkit-playsinline', 'true');
              videoEl.setAttribute('muted', 'true');
              videoEl.muted = true;
              videoEl.play().catch(() => {});
            }
            setupNativeBarcodeDetector();
          }, 120);

          await refreshAvailableCameras(scanner);
          await inspectAndApplyTrackCapabilities(scanner);
        } else {
          throw new Error(
            isBn
              ? 'ক্যামেরা চালু করা যায়নি। অনুগ্রহ করে ব্রাউজারে ক্যামেরার পারমিশন নিশ্চিত করুন।'
              : 'Could not start camera. Please verify camera permissions in your browser.'
          );
        }
      } catch (err: any) {
        if (startToken !== activeStartTokenRef.current) return;
        console.error('Camera Scanner start error:', err);
        const msg = String(err?.message || err || '');
        if (
          msg.includes('Permission') ||
          msg.includes('NotAllowedError') ||
          msg.includes('permission denied')
        ) {
          setCameraState('denied');
          setErrorMessage(
            isBn
              ? 'ক্যামেরা ব্যবহারের পারমিশন প্রয়োজন। আপনার মোবাইলের ব্রাউজার (Safari / Chrome) অ্যাড্রেস বার থেকে Allow Camera অপশন দিন।'
              : 'Camera permission required. Please allow camera access in your mobile browser settings.'
          );
        } else {
          setCameraState('error');
          setErrorMessage(
            msg ||
              (isBn
                ? 'এই ডিভাইসে ক্যামেরা পাওয়া যায়নি। আপনি গ্যালারি থেকে ছবি আপলোড করতে পারেন বা ম্যানুয়ালি কোড লিখতে পারেন।'
                : 'No camera found on this device. You can upload an image or type code manually.')
          );
        }
      }
    },
    [
      activeTab,
      handleDetectedCode,
      inspectAndApplyTrackCapabilities,
      isBn,
      isOpen,
      refreshAvailableCameras,
      setupNativeBarcodeDetector,
      stopScannerSafely,
    ]
  );

  // Toggle Torch
  const toggleTorch = async () => {
    if (!scannerRef.current || !hasTorch) return;
    try {
      const next = !torchEnabled;
      await scannerRef.current.applyVideoConstraints({
        advanced: [{ torch: next } as any],
      });
      setTorchEnabled(next);
    } catch (e) {
      console.warn('Torch toggle failed:', e);
    }
  };

  // Apply Hardware Zoom
  const handleZoomChange = async (nextZoom: number) => {
    if (!scannerRef.current || !zoomRange) return;
    const clamped = Math.max(zoomRange.min, Math.min(zoomRange.max, nextZoom));
    setZoomValue(clamped);
    try {
      await scannerRef.current.applyVideoConstraints({
        advanced: [{ zoom: clamped } as any],
      });
    } catch (e) {
      console.warn('Zoom adjust failed:', e);
    }
  };

  // Trigger Refocus (helps macro/close-up IMEI stickers snap sharp on mobile)
  const handleRefocus = async () => {
    if (!scannerRef.current) return;
    setIsRefocusing(true);
    try {
      const capabilities: any = scannerRef.current.getRunningTrackCapabilities?.();
      const focusModes: string[] = Array.isArray(capabilities?.focusMode) ? capabilities.focusMode : [];
      if (focusModes.includes('single-shot')) {
        await scannerRef.current.applyVideoConstraints({
          advanced: [{ focusMode: 'single-shot' } as any],
        });
      }
      if (focusModes.includes('continuous')) {
        setTimeout(async () => {
          try {
            await scannerRef.current?.applyVideoConstraints({
              advanced: [{ focusMode: 'continuous' } as any],
            });
          } catch {
            // ignore
          }
        }, 250);
      }
    } catch {
      // ignore
    } finally {
      setTimeout(() => setIsRefocusing(false), 450);
    }
  };

  // Switch Camera
  const handleSwitchCamera = () => {
    if (cameras.length <= 1) return;
    const currentIndex = cameras.findIndex((c) => c.id === selectedCameraId);
    const nextIndex = currentIndex >= 0 ? (currentIndex + 1) % cameras.length : 0;
    const nextCam = cameras[nextIndex];
    setSelectedCameraId(nextCam.id);
    void startScanner(nextCam.id);
  };

  // Multi-pass Barcode Image Decoder (Native BarcodeDetector -> scanFile -> Resized High-Contrast Canvas -> 90deg Rotate)
  const decodeBarcodeFromImageFile = async (file: File): Promise<string | null> => {
    const html5QrCode = new Html5Qrcode(tempFileContainerId, {
      formatsToSupport: SUPPORTED_FORMATS,
      verbose: false,
    });

    const tryNativeDetect = async (source: CanvasImageSource): Promise<string | null> => {
      if (typeof window === 'undefined' || !('BarcodeDetector' in window)) return null;
      try {
        const detector = new (window as any).BarcodeDetector({
          formats: NATIVE_BARCODE_FORMATS,
        });
        const found = await detector.detect(source);
        if (found && found.length > 0 && found[0].rawValue) {
          return String(found[0].rawValue);
        }
      } catch {
        // ignore native decode failure
      }
      return null;
    };

    const tryHtml5ScanFile = async (candidateFile: File): Promise<string | null> => {
      try {
        const res = await html5QrCode.scanFile(candidateFile, false);
        if (res && res.trim()) return res.trim();
      } catch {
        // try next pass
      }
      return null;
    };

    try {
      // Load full image bitmap/element for canvas enhancement passes
      let imgEl: HTMLImageElement | null = null;
      try {
        imgEl = await loadImageElementFromFile(file);
      } catch {
        imgEl = null;
      }

      // Pass 1: Native BarcodeDetector on original image
      if (imgEl) {
        const nativeRes = await tryNativeDetect(imgEl);
        if (nativeRes) return nativeRes;
      }

      // Pass 2: Html5Qrcode directly on original file
      const directRes = await tryHtml5ScanFile(file);
      if (directRes) return directRes;

      if (imgEl) {
        const srcW = imgEl.naturalWidth || imgEl.width;
        const srcH = imgEl.naturalHeight || imgEl.height;

        if (srcW > 0 && srcH > 0) {
          const maxDim = 1500;
          const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
          const targetW = Math.max(1, Math.round(srcW * scale));
          const targetH = Math.max(1, Math.round(srcH * scale));

          // Pass 3: Downscaled + high-contrast grayscale canvas (handles massive 12-48MP mobile camera photos)
          const canvas = document.createElement('canvas');
          canvas.width = targetW;
          canvas.height = targetH;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, targetW, targetH);
            ctx.filter = 'grayscale(100%) contrast(150%)';
            ctx.drawImage(imgEl, 0, 0, targetW, targetH);
            ctx.filter = 'none';

            const nativeCanvasRes = await tryNativeDetect(canvas);
            if (nativeCanvasRes) return nativeCanvasRes;

            const enhancedFile = await createFileFromCanvas(canvas, 'barcode-enhanced.png');
            if (enhancedFile) {
              const res3 = await tryHtml5ScanFile(enhancedFile);
              if (res3) return res3;
            }

            // Pass 4: 90-degree rotated canvas (helps vertical / sideways phone box stickers)
            const rotCanvas = document.createElement('canvas');
            rotCanvas.width = targetH;
            rotCanvas.height = targetW;
            const rotCtx = rotCanvas.getContext('2d');
            if (rotCtx) {
              rotCtx.fillStyle = '#ffffff';
              rotCtx.fillRect(0, 0, targetH, targetW);
              rotCtx.translate(targetH / 2, targetW / 2);
              rotCtx.rotate(Math.PI / 2);
              rotCtx.drawImage(canvas, -targetW / 2, -targetH / 2);

              const nativeRotRes = await tryNativeDetect(rotCanvas);
              if (nativeRotRes) return nativeRotRes;

              const rotatedFile = await createFileFromCanvas(rotCanvas, 'barcode-rotated.png');
              if (rotatedFile) {
                const res4 = await tryHtml5ScanFile(rotatedFile);
                if (res4) return res4;
              }
            }
          }
        }
      }

      return null;
    } finally {
      try {
        html5QrCode.clear();
      } catch {
        // ignore clear warning
      }
    }
  };

  // Handle Photo / Gallery File Upload Barcode Scanning
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsProcessingFile(true);
    setFileError('');

    try {
      await stopScannerSafely();
      const decodedText = await decodeBarcodeFromImageFile(file);

      if (decodedText) {
        handleDetectedCode(decodedText);
      } else {
        setFileError(
          isBn
            ? 'ছবিতে কোনো বারকোড পাওয়া যায়নি। কাছ থেকে স্পষ্ট আলোতে তোলা ছবি দিন অথবা কোড লিখে দিন।'
            : 'No barcode found in image. Please crop closer, ensure sharp focus/lighting, or type code.'
        );
      }
    } catch (err) {
      console.error('Scan file error:', err);
      setFileError(
        isBn
          ? 'ছবি থেকে বারকোড রিড করা সম্ভব হয়নি। পরিষ্কার আলোতে তোলা ছবি দিন।'
          : 'Could not read barcode from image. Please ensure photo is well-lit and sharp.'
      );
    } finally {
      setIsProcessingFile(false);
      if (galleryInputRef.current) galleryInputRef.current.value = '';
      if (cameraCaptureInputRef.current) cameraCaptureInputRef.current.value = '';
    }
  };

  // Handle Manual Code Submit
  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualCode.trim()) return;
    handleDetectedCode(manualCode.trim());
    setManualCode('');
  };

  // Tab change
  const handleTabChange = async (newTab: 'camera' | 'upload' | 'manual') => {
    setActiveTab(newTab);
    if (newTab !== 'camera') {
      activeStartTokenRef.current++;
      await stopScannerSafely();
    }
  };

  // Modal lifecycle
  useEffect(() => {
    if (isOpen && activeTab === 'camera') {
      const timer = setTimeout(() => {
        void startScanner();
      }, 100);
      return () => {
        clearTimeout(timer);
        activeStartTokenRef.current++;
        void stopScannerSafely();
      };
    } else {
      activeStartTokenRef.current++;
      void stopScannerSafely();
    }
  }, [isOpen, activeTab, startScanner, stopScannerSafely]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[95] bg-slate-950/85 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto overscroll-contain no-print">
      <div className="bg-slate-900 border border-slate-800 rounded-3xl shadow-2xl w-full max-w-lg overflow-hidden flex flex-col my-auto animate-in fade-in zoom-in-95 duration-150 text-white">
        {/* Offscreen container for file-based scanner */}
        <div
          id={tempFileContainerId}
          aria-hidden="true"
          className="fixed -left-[9999px] -top-[9999px] w-[300px] h-[300px] opacity-0 pointer-events-none"
        />

        {/* Header */}
        <div className="px-5 py-3.5 bg-slate-900 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-blue-600 flex items-center justify-center text-white shadow-md shadow-blue-500/40">
              <Camera className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-sm text-white tracking-wide flex items-center gap-1.5">
                <span>{displayTitle}</span>
                <span className="text-[10px] bg-emerald-500/20 text-emerald-300 px-1.5 py-0.5 rounded font-mono">
                  HD Fast Scan
                </span>
              </h3>
              <p className="text-[11px] text-slate-400">{displaySubtitle}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={async () => {
              activeStartTokenRef.current++;
              await stopScannerSafely();
              onClose();
            }}
            className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
            aria-label="Close scanner"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="flex border-b border-slate-800 bg-slate-950/60 p-1.5 gap-1.5 text-xs font-semibold">
          <button
            type="button"
            onClick={() => handleTabChange('camera')}
            className={`flex-1 py-2 px-3 rounded-xl flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
              activeTab === 'camera'
                ? 'bg-blue-600 text-white shadow-xs'
                : 'text-slate-400 hover:text-white hover:bg-slate-800'
            }`}
          >
            <Camera className="w-4 h-4" />
            <span>{isBn ? 'লাইভ ক্যামেরা' : 'Live Camera'}</span>
          </button>
          <button
            type="button"
            onClick={() => handleTabChange('upload')}
            className={`flex-1 py-2 px-3 rounded-xl flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
              activeTab === 'upload'
                ? 'bg-blue-600 text-white shadow-xs'
                : 'text-slate-400 hover:text-white hover:bg-slate-800'
            }`}
          >
            <Upload className="w-4 h-4" />
            <span>{isBn ? 'ছবি আপলোড' : 'Upload Image'}</span>
          </button>
          <button
            type="button"
            onClick={() => handleTabChange('manual')}
            className={`flex-1 py-2 px-3 rounded-xl flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
              activeTab === 'manual'
                ? 'bg-blue-600 text-white shadow-xs'
                : 'text-slate-400 hover:text-white hover:bg-slate-800'
            }`}
          >
            <Keyboard className="w-4 h-4" />
            <span>{isBn ? 'কোড লিখুন' : 'Type Code'}</span>
          </button>
        </div>

        {/* Tab 1: Live Camera Viewfinder */}
        {activeTab === 'camera' && (
          <div className="relative bg-black min-h-[320px] sm:min-h-[360px] flex items-center justify-center overflow-hidden">
            <div
              id={scannerContainerId}
              className="w-full h-full max-h-[440px] [&_video]:w-full [&_video]:h-full [&_video]:object-cover"
            />

            {/* Active Scanning Overlay & Laser Aim Line */}
            {cameraState === 'streaming' && (
              <div
                onClick={hasFocusControl ? handleRefocus : undefined}
                className={`absolute inset-0 flex flex-col items-center justify-center p-4 ${
                  hasFocusControl ? 'cursor-crosshair' : 'pointer-events-none'
                }`}
              >
                <div className="relative w-72 sm:w-80 h-36 sm:h-40 border-2 border-emerald-400/90 rounded-2xl shadow-2xl shadow-emerald-500/30 flex items-center justify-center overflow-hidden bg-emerald-500/5 pointer-events-none">
                  {/* Corner Targets */}
                  <div className="absolute top-0 left-0 w-5 h-5 border-t-4 border-l-4 border-emerald-400 rounded-tl-lg -mt-0.5 -ml-0.5" />
                  <div className="absolute top-0 right-0 w-5 h-5 border-t-4 border-r-4 border-emerald-400 rounded-tr-lg -mt-0.5 -mr-0.5" />
                  <div className="absolute bottom-0 left-0 w-5 h-5 border-b-4 border-l-4 border-emerald-400 rounded-bl-lg -mb-0.5 -ml-0.5" />
                  <div className="absolute bottom-0 right-0 w-5 h-5 border-b-4 border-r-4 border-emerald-400 rounded-br-lg -mb-0.5 -mr-0.5" />

                  {/* Red Laser Aim Line */}
                  <div className="absolute inset-x-0 h-1 bg-gradient-to-r from-transparent via-red-500 to-transparent shadow-lg shadow-red-500/90 animate-pulse animate-bounce" />

                  <div className="text-[11px] font-mono font-bold text-emerald-200 bg-slate-950/80 px-3 py-1 rounded-full border border-emerald-500/40 shadow-xs">
                    {isRefocusing
                      ? isBn
                        ? 'ফোকাস হচ্ছে...'
                        : 'Refocusing...'
                      : isBn
                      ? 'বারকোডটি লাল দাগের মাঝখানে ধরুন'
                      : 'Align barcode within red aim line'}
                  </div>
                </div>

                <div className="mt-3.5 text-center pointer-events-none">
                  <span className="text-[11.5px] text-slate-200 font-semibold bg-slate-900/90 px-3.5 py-1 rounded-full border border-slate-700 backdrop-blur-md shadow-md flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                    <span>
                      {isBn
                        ? 'আইফোন ও অ্যান্ড্রয়েড ক্যামেরা অটো-ফোকাস স্ক্যানার চালু'
                        : 'iPhone & Android Auto-Focus Scanner Active'}
                    </span>
                  </span>
                </div>
              </div>
            )}

            {/* Scanned Confirmation Banner */}
            {lastScannedCode && (
              <div className="absolute inset-x-4 bottom-4 z-20 p-3 bg-emerald-950/95 border border-emerald-400 rounded-2xl shadow-2xl flex items-center justify-between gap-3 animate-in fade-in slide-in-from-bottom-2">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-emerald-600 flex items-center justify-center text-white shrink-0 shadow-md">
                    <CheckCircle2 className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="text-[11px] font-bold text-emerald-300 uppercase tracking-wider">
                      {isBn ? 'বারকোড স্ক্যান সফল!' : 'Barcode Scan Successful!'}
                    </div>
                    <div className="font-mono text-sm font-extrabold text-white tracking-wider truncate max-w-xs">
                      {lastScannedCode}
                    </div>
                  </div>
                </div>
                <span className="text-[11px] bg-emerald-800 text-white px-2.5 py-1 rounded-full font-bold">
                  {isBn ? 'যোগ হয়েছে ✓' : 'Added ✓'}
                </span>
              </div>
            )}

            {/* Requesting State */}
            {cameraState === 'requesting' && (
              <div className="absolute inset-0 bg-slate-900/90 flex flex-col items-center justify-center p-6 text-center z-10">
                <div className="w-12 h-12 rounded-2xl bg-blue-600/20 border border-blue-500/30 flex items-center justify-center text-blue-400 mb-3 animate-spin">
                  <RefreshCw className="w-6 h-6" />
                </div>
                <h4 className="font-bold text-sm text-white">
                  {isBn ? 'ক্যামেরা চালু হচ্ছে...' : 'Starting camera...'}
                </h4>
                <p className="text-xs text-slate-400 mt-1 max-w-xs">
                  {isBn
                    ? "মোবাইল বা ল্যাপটপের ক্যামেরা সংযোগ হচ্ছে। প্রম্পট আসলে 'Allow' দিন।"
                    : "Connecting camera. Please tap 'Allow' if prompted."}
                </p>
              </div>
            )}

            {/* Permission Denied State */}
            {cameraState === 'denied' && (
              <div className="absolute inset-0 bg-slate-900 flex flex-col items-center justify-center p-6 text-center z-10 space-y-3">
                <div className="w-12 h-12 rounded-2xl bg-rose-500/20 border border-rose-500/40 flex items-center justify-center text-rose-400">
                  <ShieldAlert className="w-6 h-6" />
                </div>
                <h4 className="font-bold text-sm text-white">
                  {isBn ? 'ক্যামেরার পারমিশন প্রয়োজন' : 'Camera Permission Required'}
                </h4>
                <p className="text-xs text-slate-300 max-w-sm leading-relaxed">{errorMessage}</p>
                <div className="pt-2 flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => void startScanner()}
                    className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold transition-all cursor-pointer"
                  >
                    {isBn ? 'আবার চেষ্টা করুন' : 'Try Again'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleTabChange('manual')}
                    className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold cursor-pointer"
                  >
                    {isBn ? 'ম্যানুয়ালি কোড লিখুন' : 'Type Code Manually'}
                  </button>
                </div>
              </div>
            )}

            {/* General Error State */}
            {cameraState === 'error' && (
              <div className="absolute inset-0 bg-slate-900 flex flex-col items-center justify-center p-6 text-center z-10 space-y-3">
                <div className="w-12 h-12 rounded-2xl bg-amber-500/20 border border-amber-500/40 flex items-center justify-center text-amber-400">
                  <AlertCircle className="w-6 h-6" />
                </div>
                <h4 className="font-bold text-sm text-white">
                  {isBn ? 'ক্যামেরা পাওয়া যায়নি' : 'No Camera Found'}
                </h4>
                <p className="text-xs text-slate-300 max-w-sm leading-relaxed">{errorMessage}</p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => void startScanner()}
                    className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold transition-all cursor-pointer"
                  >
                    {isBn ? 'পুনরায় চেষ্টা' : 'Retry'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleTabChange('manual')}
                    className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-bold transition-all cursor-pointer"
                  >
                    {isBn ? 'কোড লিখুন' : 'Type Code'}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Tab 2: Upload Photo / Gallery */}
        {activeTab === 'upload' && (
          <div className="p-6 sm:p-8 flex flex-col items-center justify-center text-center space-y-4 min-h-[300px]">
            <div className="w-16 h-16 rounded-2xl bg-blue-600/20 border border-blue-500/30 flex items-center justify-center text-blue-400">
              <ImageIcon className="w-8 h-8" />
            </div>
            <div>
              <h4 className="font-bold text-base text-white">
                {isBn ? 'ছবি বা গ্যালারি থেকে বারকোড স্ক্যান করুন' : 'Scan Barcode from Photo or Gallery'}
              </h4>
              <p className="text-xs text-slate-400 max-w-xs mt-1">
                {isBn
                  ? 'ফোনের গ্যালারি/স্ক্রিনশট থেকে ছবি বাছাই করুন অথবা সরাসরি ক্যামেরা দিয়ে ছবি তুলে স্ক্যান করুন।'
                  : 'Choose an existing photo/screenshot from your gallery or snap a crisp close-up photo.'}
              </p>
            </div>

            <input
              ref={galleryInputRef}
              type="file"
              accept="image/*"
              onChange={handleFileUpload}
              className="hidden"
              id="barcode-gallery-upload-input"
            />

            <input
              ref={cameraCaptureInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              onChange={handleFileUpload}
              className="hidden"
              id="barcode-camera-capture-input"
            />

            <div className="flex flex-wrap items-center justify-center gap-2.5 w-full">
              <label
                htmlFor="barcode-gallery-upload-input"
                className="flex-1 min-w-[160px] px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs shadow-md shadow-blue-500/30 cursor-pointer transition-all flex items-center justify-center gap-2"
              >
                <ImageIcon className="w-4 h-4" />
                <span>
                  {isProcessingFile
                    ? isBn
                      ? 'রিড হচ্ছে...'
                      : 'Decoding...'
                    : isBn
                    ? 'গ্যালারি / ফাইল বাছাই করুন'
                    : 'Choose from Gallery'}
                </span>
              </label>

              <label
                htmlFor="barcode-camera-capture-input"
                className="flex-1 min-w-[150px] px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 font-bold text-xs cursor-pointer transition-all flex items-center justify-center gap-2"
              >
                <Camera className="w-4 h-4 text-emerald-400" />
                <span>{isBn ? 'ক্যামেরায় ছবি তুলুন' : 'Take Photo'}</span>
              </label>
            </div>

            {fileError && (
              <div className="p-3 bg-rose-950/80 border border-rose-600 rounded-xl text-xs text-rose-300 max-w-sm">
                {fileError}
              </div>
            )}
          </div>
        )}

        {/* Tab 3: Manual / USB Scanner Input */}
        {activeTab === 'manual' && (
          <form onSubmit={handleManualSubmit} className="p-6 sm:p-8 space-y-4 min-h-[300px] flex flex-col justify-center">
            <div>
              <label className="block text-xs font-bold text-slate-300 mb-1.5">
                {isBn ? 'বারকোড, SKU বা ১৫ ডিজিটের IMEI টাইপ করুন:' : 'Type Barcode, SKU or 15-Digit IMEI:'}
              </label>
              <input
                type="text"
                autoFocus
                value={manualCode}
                onChange={(e) => setManualCode(e.target.value)}
                placeholder={isBn ? 'যেমন: 356984110294821 বা 880609123456' : 'e.g. 356984110294821 or 880609123456'}
                className="w-full text-sm font-mono font-bold bg-slate-950 text-white px-4 py-3 rounded-xl border border-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500 shadow-inner"
              />
              <p className="text-[11px] text-slate-400 mt-1">
                {isBn
                  ? 'USB হ্যান্ডহেল্ড বারকোড গান স্ক্যানার দিয়ে স্ক্যান করলেও এখানে ইনপুট হয়ে যাবে।'
                  : 'USB handheld barcode scanner guns can also scan directly into this field.'}
              </p>
            </div>

            <div className="flex gap-2">
              <button
                type="submit"
                disabled={!manualCode.trim()}
                className="flex-1 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-bold transition-colors cursor-pointer"
              >
                {isBn ? 'কোড নিশ্চিত করুন' : 'Confirm Code'}
              </button>
            </div>
          </form>
        )}

        {/* Camera Controls Toolbar (Zoom + Refocus + Lens Switch + Flash + Continuous) */}
        {activeTab === 'camera' && (
          <div className="px-4 sm:px-5 py-3 bg-slate-900 border-t border-slate-800 space-y-2.5 text-xs">
            {/* Hardware Zoom Slider when supported by mobile rear lens */}
            {cameraState === 'streaming' && zoomRange && (
              <div className="flex items-center gap-2.5 bg-slate-950/70 px-3 py-1.5 rounded-xl border border-slate-800">
                <ZoomIn className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                <span className="text-[11px] font-bold text-slate-300 shrink-0">
                  {zoomValue.toFixed(1)}x
                </span>
                <input
                  type="range"
                  min={zoomRange.min}
                  max={zoomRange.max}
                  step={zoomRange.step}
                  value={zoomValue}
                  onChange={(e) => void handleZoomChange(parseFloat(e.target.value))}
                  className="flex-1 accent-blue-500 cursor-pointer h-1.5"
                  aria-label="Camera zoom"
                />
                <button
                  type="button"
                  onClick={() => void handleZoomChange(zoomRange.min)}
                  className="px-2 py-0.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-[10px] font-bold text-slate-300 cursor-pointer"
                >
                  1x
                </button>
                {zoomRange.max >= 2 && (
                  <button
                    type="button"
                    onClick={() => void handleZoomChange(2)}
                    className="px-2 py-0.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-[10px] font-bold text-slate-300 cursor-pointer"
                  >
                    2x
                  </button>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {cameras.length > 1 && (
                  <button
                    type="button"
                    onClick={handleSwitchCamera}
                    className="px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 font-medium flex items-center gap-1.5 transition-colors cursor-pointer"
                    title="Switch camera lens"
                  >
                    <FlipHorizontal className="w-3.5 h-3.5 text-blue-400" />
                    <span>
                      {isBn ? `ক্যামেরা (${cameras.length})` : `Switch (${cameras.length})`}
                    </span>
                  </button>
                )}

                {hasFocusControl && cameraState === 'streaming' && (
                  <button
                    type="button"
                    onClick={() => void handleRefocus()}
                    className={`px-2.5 py-1.5 rounded-xl border font-medium flex items-center gap-1.5 transition-colors cursor-pointer ${
                      isRefocusing
                        ? 'bg-emerald-500/20 border-emerald-400 text-emerald-300'
                        : 'bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700'
                    }`}
                    title={isBn ? 'ফোকাস ঠিক করুন' : 'Tap to Refocus'}
                  >
                    <Focus className="w-3.5 h-3.5 text-emerald-400" />
                    <span>{isBn ? 'ফোকাস' : 'Focus'}</span>
                  </button>
                )}

                {hasTorch && (
                  <button
                    type="button"
                    onClick={() => void toggleTorch()}
                    className={`px-2.5 py-1.5 rounded-xl border font-medium flex items-center gap-1.5 transition-colors cursor-pointer ${
                      torchEnabled
                        ? 'bg-amber-500/20 border-amber-400 text-amber-300'
                        : 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700'
                    }`}
                    title={isBn ? 'ফ্ল্যাশ লাইট' : 'Flashlight'}
                  >
                    {torchEnabled ? (
                      <ZapOff className="w-3.5 h-3.5 text-amber-400" />
                    ) : (
                      <Zap className="w-3.5 h-3.5 text-slate-400" />
                    )}
                    <span>{isBn ? 'ফ্ল্যাশ' : 'Flash'}</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setContinuousMode(!continuousMode)}
                  className={`px-2.5 py-1.5 rounded-xl border font-medium text-[11px] transition-colors cursor-pointer ${
                    continuousMode
                      ? 'bg-emerald-600/30 border-emerald-500 text-emerald-200'
                      : 'bg-slate-800 border-slate-700 text-slate-400 hover:text-slate-200'
                  }`}
                  title={isBn ? 'একটানা একাধিক স্ক্যান' : 'Continuous multiple scan'}
                >
                  {isBn
                    ? `একটানা: ${continuousMode ? 'চালু' : 'বন্ধ'}`
                    : `Multi: ${continuousMode ? 'ON' : 'OFF'}`}
                </button>
              </div>

              <button
                type="button"
                onClick={async () => {
                  activeStartTokenRef.current++;
                  await stopScannerSafely();
                  onClose();
                }}
                className="px-4 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-bold cursor-pointer transition-colors border border-slate-700"
              >
                {isBn ? 'সম্পন্ন' : 'Done'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
