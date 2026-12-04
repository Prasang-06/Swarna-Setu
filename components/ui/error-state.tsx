import React from "react";
import { AlertCircle, RefreshCw } from "lucide-react";

export interface ErrorStateProps {
  title?: string;
  message: string;
  onRetry?: () => void;
  className?: string;
}

export function ErrorState({
  title = "Something went wrong",
  message,
  onRetry,
  className = "",
}: ErrorStateProps) {
  return (
    <div
      className={`aurivon-error-state ${className}`}
      role="alert"
    >
      <div className="aurivon-error-icon">
        <AlertCircle size={22} aria-hidden="true" />
      </div>
      <h3>{title}</h3>
      <p>{message}</p>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="button button--light button--sm"
        >
          <RefreshCw size={13} aria-hidden="true" />
          <span>Try again</span>
        </button>
      )}
    </div>
  );
}

