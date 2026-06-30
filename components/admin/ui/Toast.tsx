"use client";

export interface ToastState {
  message: string;
  tone: "success" | "error";
}

interface ToastProps {
  toast: ToastState | null;
  onDismiss?: () => void;
}

export default function Toast({ toast, onDismiss }: ToastProps) {
  if (!toast) return null;
  const isError = toast.tone === "error";
  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="toast"
      className={`fixed bottom-6 right-6 z-[60] flex items-center gap-3 px-4 py-3 shadow-lg border font-body text-sm max-w-md ${
        isError
          ? "bg-red-50 border-red-200 text-red-800"
          : "bg-white border-emerald-200 text-emerald-900"
      }`}
    >
      <span
        className={`material-symbols-outlined text-[20px] ${
          isError ? "text-red-600" : "text-emerald-600"
        }`}
      >
        {isError ? "error" : "check_circle"}
      </span>
      <span>{toast.message}</span>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss notification"
          className="text-gray-400 hover:text-gray-600 ml-1"
        >
          <span aria-hidden className="material-symbols-outlined text-[16px]">close</span>
        </button>
      )}
    </div>
  );
}
