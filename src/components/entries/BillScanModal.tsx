import React, { useState, useEffect, useRef } from 'react';
import {
  Camera,
  Upload,
  Sparkles,
  AlertTriangle,
  FileText,
  FileCheck2,
  ScanLine,
  Image as ImageIcon,
} from 'lucide-react';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';
import { Customer, ExtractionPipelineOutput } from '../../types';
import { api } from '../../api/client';
import { AddEntryDraftData } from './AddEntryModal';
import { DocumentReviewWorkspace } from './DocumentReviewWorkspace';

interface BillScanModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (customerId?: string) => void;
  customers: Customer[];
  initialMode?: 'camera' | 'upload';
  preselectedCustomerId?: string;
  onFallbackToManual?: (partialData?: AddEntryDraftData) => void;
  onCustomerCreated?: () => void;
}

type ScanStep = 'capture' | 'camera_live' | 'files_preview' | 'processing' | 'review' | 'error';

export const BillScanModal: React.FC<BillScanModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
  customers,
  initialMode = 'camera',
  preselectedCustomerId,
  onFallbackToManual,
  onCustomerCreated,
}) => {
  const [step, setStep] = useState<ScanStep>('capture');
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [extractionResult, setExtractionResult] = useState<ExtractionPipelineOutput | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [processingStage, setProcessingStage] = useState(1);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      setStep('capture');
      setSelectedFiles([]);
      setPreviewUrl(null);
      setExtractionResult(null);
      setErrorMessage(null);
      setProcessingStage(1);
    } else {
      stopCameraStream();
    }
  }, [isOpen]);

  useEffect(() => {
    return () => {
      if (previewUrl && previewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(previewUrl);
      }
    };
  }, [previewUrl]);

  const stopCameraStream = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
  };

  const startCamera = async () => {
    setErrorMessage(null);
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        fileInputRef.current?.click();
        return;
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } },
      });
      streamRef.current = stream;
      setStep('camera_live');
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
      }, 50);
    } catch {
      fileInputRef.current?.click();
    }
  };

  const captureCameraSnapshot = () => {
    if (!videoRef.current) return;
    const video = videoRef.current;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 1024;
    canvas.height = video.videoHeight || 768;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        const captured = new File([blob], `camera_bill_${Date.now()}.jpg`, { type: 'image/jpeg' });
        stopCameraStream();
        setSelectedFiles([captured]);
        setPreviewUrl(URL.createObjectURL(blob));
        setStep('files_preview');
      },
      'image/jpeg',
      0.92
    );
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;
    const arr = Array.from(fileList);
    setSelectedFiles(arr);
    if (arr[0].type.startsWith('image/')) {
      setPreviewUrl(URL.createObjectURL(arr[0]));
    } else {
      setPreviewUrl(null);
    }
    setStep('files_preview');
    // Reset input so re-selecting same file works
    e.target.value = '';
  };

  const runExtraction = async (params: {
    files?: File[];
    sampleType?: 'digital_pdf' | 'scanned_pdf' | 'image' | 'handwritten';
  }) => {
    setStep('processing');
    setErrorMessage(null);
    setProcessingStage(1);

    const t1 = setTimeout(() => setProcessingStage(2), 350);
    const t2 = setTimeout(() => setProcessingStage(3), 900);
    const t3 = setTimeout(() => setProcessingStage(4), 1600);

    try {
      const response = await api.extractDocuments({
        ...params,
        preselectedCustomerId,
      });
      clearTimeout(t1);
      clearTimeout(t2);
      clearTimeout(t3);

      if (response?.extraction) {
        setExtractionResult(response.extraction);
        setStep('review');
      } else {
        throw new Error('Document extraction returned empty data.');
      }
    } catch (err: any) {
      clearTimeout(t1);
      clearTimeout(t2);
      clearTimeout(t3);
      setErrorMessage(err?.message || 'Unable to extract data from this document.');
      setStep('error');
    }
  };

  const handleFallback = () => {
    stopCameraStream();
    onClose();
    if (onFallbackToManual) {
      onFallbackToManual({
        customerId: preselectedCustomerId,
        type: 'purchase',
        notes: 'Manual bill entry fallback',
      });
    }
  };

  const activeCustomer = customers.find((c) => c.id === preselectedCustomerId);

  // Full-screen side-by-side workspace once extraction completes
  if (isOpen && step === 'review' && extractionResult) {
    return (
      <DocumentReviewWorkspace
        extraction={extractionResult}
        customers={customers}
        preselectedCustomerId={preselectedCustomerId}
        onCancel={() => {
          setExtractionResult(null);
          onClose();
        }}
        onRetry={() => {
          setExtractionResult(null);
          setStep('capture');
        }}
        onSuccess={(cId) => {
          setExtractionResult(null);
          onSuccess(cId);
          onClose();
        }}
        onCustomerCreated={onCustomerCreated}
      />
    );
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={() => {
        stopCameraStream();
        onClose();
      }}
      title="Scan or Upload Document (PDF & OCR)"
      subtitle="Upload bill photos, handwritten receipts, or PDFs — opens Simple Scan Entry or Advanced Invoice"
      maxWidth="lg"
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="application/pdf,image/jpeg,image/png,image/webp"
        multiple
        onChange={handleFileChange}
        className="hidden"
      />

      {/* Progress Bar */}
      <div className="flex items-center justify-between pb-3 mb-4 border-b border-slate-100 text-[10px] font-bold uppercase tracking-wider text-slate-400">
        <span className={step === 'capture' || step === 'camera_live' || step === 'files_preview' ? 'text-blue-600' : ''}>
          1. Select Bill / Photo
        </span>
        <span>→</span>
        <span className={step === 'processing' ? 'text-blue-600' : ''}>
          2. Smart Extraction
        </span>
        <span>→</span>
        <span>3. Simple or Advanced Review</span>
      </div>

      {activeCustomer && (
        <div className="p-2.5 mb-4 bg-blue-50 border border-blue-200 rounded-xl flex items-center justify-between text-xs text-blue-900 font-medium">
          <span>
            Target Party: <strong className="font-bold">{activeCustomer.name}</strong>
          </span>
          <span className="text-[11px] text-blue-700">{activeCustomer.phone}</span>
        </div>
      )}

      {/* 1. CAPTURE / UPLOAD */}
      {step === 'capture' && (
        <div className="space-y-5 pt-1">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <button
              type="button"
              onClick={startCamera}
              className={`p-5 rounded-2xl border text-center transition-all cursor-pointer flex flex-col items-center justify-center gap-3 active:scale-95 ${
                initialMode === 'camera'
                  ? 'bg-blue-600 hover:bg-blue-700 text-white border-blue-600'
                  : 'bg-white hover:bg-slate-50 text-slate-900 border-slate-200'
              }`}
            >
              <div className={`w-11 h-11 rounded-xl flex items-center justify-center ${initialMode === 'camera' ? 'bg-white/20 text-white' : 'bg-blue-50 text-blue-600'}`}>
                <Camera className="w-5 h-5" />
              </div>
              <div>
                <p className="text-sm font-bold">Capture Receipt Photo</p>
                <p className={`text-xs mt-0.5 ${initialMode === 'camera' ? 'text-blue-100' : 'text-slate-500'}`}>
                  Use device camera
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className={`p-5 rounded-2xl border text-center transition-all cursor-pointer flex flex-col items-center justify-center gap-3 active:scale-95 ${
                initialMode === 'upload'
                  ? 'bg-blue-600 hover:bg-blue-700 text-white border-blue-600'
                  : 'bg-white hover:bg-slate-50 text-slate-900 border-slate-200'
              }`}
            >
              <div className={`w-11 h-11 rounded-xl flex items-center justify-center ${initialMode === 'upload' ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-700'}`}>
                <Upload className="w-5 h-5" />
              </div>
              <div>
                <p className="text-sm font-bold">Upload PDF or Images</p>
                <p className={`text-xs mt-0.5 ${initialMode === 'upload' ? 'text-blue-100' : 'text-slate-500'}`}>
                  Digital PDF, Scanned PDF, JPG, PNG, WEBP
                </p>
              </div>
            </button>
          </div>

          {/* Showcase Sample Documents */}
          <div className="pt-3 border-t border-slate-100 space-y-2.5">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 text-center">
              Or Test Instant Showcase Documents
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => runExtraction({ sampleType: 'digital_pdf' })}
                icon={<FileCheck2 className="w-3.5 h-3.5 text-blue-600" />}
              >
                Sample Digital PDF
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => runExtraction({ sampleType: 'scanned_pdf' })}
                icon={<ScanLine className="w-3.5 h-3.5 text-indigo-600" />}
              >
                Sample Scanned PDF
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => runExtraction({ sampleType: 'image' })}
                icon={<ImageIcon className="w-3.5 h-3.5 text-emerald-600" />}
              >
                Sample Receipt PNG
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => runExtraction({ sampleType: 'handwritten' })}
                icon={<FileText className="w-3.5 h-3.5 text-amber-600" />}
              >
                Sample Handwritten Slip
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* LIVE CAMERA */}
      {step === 'camera_live' && (
        <div className="space-y-4">
          <div className="relative w-full aspect-4/3 max-h-[360px] bg-black rounded-2xl overflow-hidden flex items-center justify-center">
            <video ref={videoRef} autoPlay playsInline muted className="w-full h-full object-cover" />
            <div className="absolute inset-5 border-2 border-dashed border-white/70 rounded-2xl pointer-events-none flex flex-col justify-between p-3">
              <p className="text-[11px] text-white font-bold bg-black/60 px-3 py-1 rounded-md text-center mx-auto">
                Center receipt within frame
              </p>
            </div>
          </div>
          <div className="flex items-center justify-between pt-1">
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                stopCameraStream();
                setStep('capture');
              }}
            >
              Cancel
            </Button>
            <Button type="button" onClick={captureCameraSnapshot} icon={<Camera className="w-4 h-4" />}>
              Capture Photo
            </Button>
          </div>
        </div>
      )}

      {/* SELECTED FILES PREVIEW */}
      {step === 'files_preview' && selectedFiles.length > 0 && (
        <div className="space-y-4">
          {previewUrl ? (
            <div className="max-h-64 w-full rounded-xl overflow-hidden border border-slate-200 bg-slate-100 flex items-center justify-center">
              <img src={previewUrl} alt="Document preview" className="max-h-64 w-auto object-contain" />
            </div>
          ) : (
            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-2">
              {selectedFiles.map((f, idx) => (
                <div key={idx} className="flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2 font-semibold text-slate-800">
                    <FileText className="w-4 h-4 text-blue-600" />
                    <span>{f.name}</span>
                  </div>
                  <span className="font-mono text-slate-500">
                    {(f.size / 1024).toFixed(1)} KB
                  </span>
                </div>
              ))}
            </div>
          )}

          <div className="flex items-center justify-between pt-2 border-t border-slate-100">
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setSelectedFiles([]);
                setPreviewUrl(null);
                setStep('capture');
              }}
            >
              Choose Different File
            </Button>
            <Button
              type="button"
              onClick={() => runExtraction({ files: selectedFiles })}
              icon={<Sparkles className="w-4 h-4" />}
            >
              Extract & Review ({selectedFiles.length} file{selectedFiles.length > 1 ? 's' : ''})
            </Button>
          </div>
        </div>
      )}

      {/* PROCESSING */}
      {step === 'processing' && (
        <div className="py-6 text-center space-y-5">
          <div>
            <h4 className="text-base font-bold text-slate-900">
              Processing Document Pipeline
            </h4>
            <p className="text-xs text-slate-500 mt-0.5">
              Running PDF text extraction, OCR preprocessing, and schema validation
            </p>
          </div>

          <div className="max-w-sm mx-auto space-y-2.5 text-left bg-slate-50 p-4 rounded-xl border border-slate-200 text-xs font-semibold">
            <div className={`flex items-center gap-2.5 ${processingStage >= 1 ? 'text-blue-700' : 'text-slate-400'}`}>
              <span className={`w-2 h-2 rounded-full ${processingStage >= 1 ? 'bg-blue-600' : 'bg-slate-300'}`} />
              <span>1. Validating file signature & storing original</span>
            </div>
            <div className={`flex items-center gap-2.5 ${processingStage >= 2 ? 'text-blue-700' : 'text-slate-400'}`}>
              <span className={`w-2 h-2 rounded-full ${processingStage >= 2 ? 'bg-blue-600' : 'bg-slate-300'}`} />
              <span>2. Extracting PDF text & rendering pages</span>
            </div>
            <div className={`flex items-center gap-2.5 ${processingStage >= 3 ? 'text-blue-700' : 'text-slate-400'}`}>
              <span className={`w-2 h-2 rounded-full ${processingStage >= 3 ? 'bg-blue-600' : 'bg-slate-300'}`} />
              <span>3. Running OCR & preprocessing scanned layers</span>
            </div>
            <div className={`flex items-center gap-2.5 ${processingStage >= 4 ? 'text-blue-700' : 'text-slate-400'}`}>
              <span className={`w-2 h-2 rounded-full ${processingStage >= 4 ? 'bg-blue-600' : 'bg-slate-300'}`} />
              <span>4. Structuring invoice fields & duplicate checks</span>
            </div>
          </div>
        </div>
      )}

      {/* ERROR */}
      {step === 'error' && (
        <div className="py-6 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center mx-auto border border-amber-200">
            <AlertTriangle className="w-6 h-6" />
          </div>
          <div>
            <h4 className="text-base font-bold text-slate-900">
              Document Extraction Could Not Complete
            </h4>
            <p className="text-xs text-slate-600 max-w-md mx-auto mt-1">
              {errorMessage || 'Please try a clearer file, an unprotected PDF, or enter the bill manually.'}
            </p>
          </div>
          <div className="flex items-center justify-center gap-3 pt-2">
            <Button variant="secondary" onClick={() => setStep('capture')}>
              Try Another Document
            </Button>
            <Button onClick={handleFallback} icon={<FileText className="w-4 h-4" />}>
              Enter Manually
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
};
