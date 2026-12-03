/**
 * Standardized result envelope for Server Actions and API Route Handlers.
 * Ensures consistent error formatting, predictable client handling,
 * and zero internal exception leakage.
 */

export interface ActionSuccess<T> {
  success: true;
  data: T;
}

export interface ActionErrorDetail {
  field?: string;
  code: string;
  message: string;
}

export interface ActionFailure {
  success: false;
  error: {
    code: string;
    message: string;
    details?: ActionErrorDetail[];
  };
}

export type ActionResponse<T> = ActionSuccess<T> | ActionFailure;

export function successResponse<T>(data: T): ActionSuccess<T> {
  return { success: true, data };
}

export function errorResponse(
  code: string,
  message: string,
  details?: ActionErrorDetail[]
): ActionFailure {
  return {
    success: false,
    error: {
      code,
      message,
      ...(details && details.length > 0 ? { details } : {}),
    },
  };
}

