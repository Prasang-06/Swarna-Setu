import React from "react";
import { Loader2 } from "lucide-react";

export interface LoadingStateProps {
  message?: string;
  subMessage?: string;
  className?: string;
}

export function LoadingState({
  message = "Loading...",
  subMessage,
  className = "",
}: LoadingStateProps) {
  return (
    <div
      className={`flex flex-col items-center justify-center p-8 text-center min-h-[240px] ${className}`}
      role="status"
      aria-live="polite"
    >
      <Loader2 className="h-8 w-8 animate-spin text-amber-600 mb-3" aria-hidden="true" />
      <p className="text-sm font-medium text-slate-700">{message}</p>
      {subMessage && (
        <p className="text-xs text-slate-500 mt-1 max-w-sm">{subMessage}</p>
      )}
      <span className="sr-only">{message}</span>
    </div>
  );
}

