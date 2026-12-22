import React, { useId, useRef, useState, useCallback } from "react";
import { cn } from "@/lib/utils";
import { Upload, X, AlertCircle, Check } from "lucide-react";

export const DEFAULT_SPACE_IMG = "https://images.unsplash.com/photo-1497366216548-37526070297c?w=600&h=400&fit=crop&auto=format";

interface ImageUploaderProps {
  value: string;
  onChange: (url: string) => void;
  onUpload: (file: File) => Promise<string | null>;
  uploading?: boolean;
  error?: string;
}

export function ImageUploader({ value, onChange, onUpload, uploading = false, error }: ImageUploaderProps) {
  const id = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [previewError, setPreviewError] = useState(false);
  const [localUploading, setLocalUploading] = useState(false);
  const [localError, setLocalError] = useState("");

  const isUploading = uploading || localUploading;
  const hasImage = !previewError && value && value !== DEFAULT_SPACE_IMG;

  const handleFile = useCallback(async (file: File) => {
    if (!file.type.startsWith("image/")) {
      setLocalError("El archivo debe ser una imagen (PNG, JPG, WebP)");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setLocalError("La imagen no puede superar los 5 MB");
      return;
    }

    setLocalError("");
    setPreviewError(false);
    setLocalUploading(true);

    const url = await onUpload(file);

    if (url) {
      onChange(url);
    } else {
      setLocalError("Error al subir la imagen. Inténtalo de nuevo.");
    }

    setLocalUploading(false);
  }, [onUpload, onChange]);

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) handleFile(file);
  }, [handleFile]);

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) handleFile(file);
    e.target.value = "";
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      inputRef.current?.click();
    }
  };

  const handleRemove = (e: React.MouseEvent) => {
    e.stopPropagation();
    onChange(DEFAULT_SPACE_IMG);
    setPreviewError(false);
  };

  const displayError = error || localError;

  return (
    <div className="space-y-1.5">
      <label className="block text-sm font-medium text-slate-700">
        Imagen del espacio
        <span className="text-slate-400 font-normal ml-1">(opcional)</span>
      </label>

      <div
        role="button"
        tabIndex={0}
        aria-label="Subir imagen del espacio. Pulsa Enter o espacio para seleccionar archivo."
        onClick={() => { if (!isUploading) inputRef.current?.click(); }}
        onKeyDown={handleKeyDown}
        onDrop={handleDrop}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        className={cn(
          "relative overflow-hidden rounded-xl border-2 border-dashed transition-all duration-200 cursor-pointer",
          "focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2",
          dragging
            ? "border-blue-400 bg-blue-50"
            : displayError
              ? "border-red-300 bg-red-50"
              : hasImage
                ? "border-slate-200 bg-slate-50"
                : "border-slate-300 bg-slate-50 hover:border-slate-400 hover:bg-slate-100"
        )}
      >
        <input
          ref={inputRef}
          id={id}
          type="file"
          accept="image/*"
          onChange={handleInputChange}
          className="sr-only"
          aria-hidden="true"
          disabled={isUploading}
        />

        {isUploading ? (
          <div className="flex flex-col items-center justify-center py-12 px-4">
            <div className="w-10 h-10 border-2 border-blue-500 border-t-transparent rounded-full animate-spin mb-3" role="status" aria-label="Subiendo imagen"/>
            <p className="text-sm font-medium text-slate-600">Subiendo imagen…</p>
          </div>
        ) : hasImage ? (
          <div className="relative group">
            <img
              src={value}
              alt="Vista previa del espacio"
              onError={() => setPreviewError(true)}
              className="w-full h-48 object-cover rounded-xl"
            />
            <div className="absolute inset-0 bg-black/0 group-hover:bg-black/40 transition-colors duration-200 rounded-xl flex items-center justify-center">
              <span className="text-white/0 group-hover:text-white text-sm font-medium transition-all duration-200 pointer-events-none">
                Pulsa o arrastra para cambiar
              </span>
            </div>
            <button
              type="button"
              onClick={handleRemove}
              aria-label="Eliminar imagen"
              className="absolute top-2 right-2 p-1.5 bg-white/90 hover:bg-white rounded-lg shadow-sm border border-slate-200 text-slate-500 hover:text-red-600 transition-colors opacity-0 group-hover:opacity-100 focus:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400"
            >
              <X size={14}/>
            </button>
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center py-12 px-4">
            <div className={cn(
              "w-12 h-12 rounded-full flex items-center justify-center mb-3 transition-colors duration-200",
              dragging ? "bg-blue-100 text-blue-600" : "bg-slate-200 text-slate-400"
            )}>
              <Upload size={20} className={cn(dragging && "animate-bounce")}/>
            </div>
            <p className="text-sm font-medium text-slate-600 mb-1">
              {dragging ? "Suelta la imagen aquí" : "Arrastra una imagen o pulsa para subir"}
            </p>
            <p className="text-xs text-slate-400">
              PNG, JPG o WebP · Máx 5 MB
            </p>
          </div>
        )}
      </div>

      {displayError && (
        <p className="flex items-center gap-1.5 text-xs text-red-600 mt-1" role="alert">
          <AlertCircle size={12}/> {displayError}
        </p>
      )}
    </div>
  );
}
