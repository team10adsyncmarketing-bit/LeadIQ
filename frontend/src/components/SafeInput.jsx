import React, { forwardRef, useState } from "react";
import {
  POLICY_RULES,
  isDeltaAllowed,
  checkForbiddenChars,
  validateFieldByType
} from "../../../shared/inputPolicy.js";

function resolvePolicyType(policyType, htmlType) {
  if (policyType && POLICY_RULES[policyType]) return policyType;
  switch ((htmlType || "").toLowerCase()) {
    case "email":
      return "email";
    case "tel":
    case "phone":
      return "phone";
    case "number":
      return "number";
    case "url":
      return "url";
    case "search":
      return "search";
    case "date":
      return "date";
    case "time":
      return "time";
    case "password":
      return "password";
    case "checkbox":
      return "checkbox";
    case "file":
      return "file";
    default:
      return "label";
  }
}

function getInputMode(policy, explicit) {
  if (explicit) return explicit;
  if (policy === "email") return "email";
  if (policy === "phone") return "tel";
  if (policy === "number") return "decimal";
  if (policy === "url") return "url";
  if (policy === "search") return "search";
  return "text";
}

const SafeInput = forwardRef(function SafeInput(
  {
    as = "input",
    policyType,
    type = "text",
    value,
    onChange,
    onBlur,
    onBeforeInput,
    onPaste,
    onValidationChange,
    required = false,
    showHint = false,
    error: externalError,
    hint,
    maxLength,
    inputMode,
    className = "",
    containerClassName = "",
    children,
    ...rest
  },
  ref
) {
  const [internalError, setInternalError] = useState("");
  const resolvedPolicy = resolvePolicyType(policyType, type);
  const rule = POLICY_RULES[resolvedPolicy];

  if (resolvedPolicy === "checkbox" || resolvedPolicy === "file") {
    return (
      <input
        ref={ref}
        type={resolvedPolicy}
        value={resolvedPolicy === "file" ? undefined : value}
        onChange={onChange}
        onBlur={onBlur}
        className={className}
        {...rest}
      />
    );
  }

  const isNonCharRestricted = resolvedPolicy === "date" || resolvedPolicy === "time";

  const reportError = (msg) => {
    setInternalError(msg);
    onValidationChange?.(!msg, msg);
  };

  const handleBeforeInput = (e) => {
    onBeforeInput?.(e);
    if (e.defaultPrevented || isNonCharRestricted || rest.readOnly || rest.disabled) return;
    const data = e.data;
    if (!data) return;

    const forbidden = checkForbiddenChars(data);
    if (forbidden || !isDeltaAllowed(resolvedPolicy, data)) {
      e.preventDefault();
      reportError(forbidden || rule?.hint || "Disallowed character blocked.");
    } else if (internalError) {
      reportError("");
    }
  };

  const handlePaste = (e) => {
    onPaste?.(e);
    if (e.defaultPrevented || isNonCharRestricted || rest.readOnly || rest.disabled) return;
    const pasted = e.clipboardData?.getData("text") || "";
    if (!pasted) return;

    const forbidden = checkForbiddenChars(pasted);
    if (forbidden || !isDeltaAllowed(resolvedPolicy, pasted)) {
      e.preventDefault();
      reportError(
        forbidden || `Pasted text rejected: ${rule?.hint || "contains disallowed characters."}`
      );
    } else if (internalError) {
      reportError("");
    }
  };

  const handleChange = (e) => {
    const nextVal = e.target.value;
    if (!isNonCharRestricted && nextVal) {
      const forbidden = checkForbiddenChars(nextVal);
      if (forbidden || !isDeltaAllowed(resolvedPolicy, nextVal)) {
        // Reject disallowed characters: keep existing React state untouched and display inline rule error
        if (value !== undefined) {
          e.target.value = String(value);
        }
        reportError(forbidden || rule?.hint || "Disallowed characters are not allowed.");
        return;
      }
    }
    if (internalError) {
      reportError("");
    }
    onChange?.(e);
  };

  const handleBlur = (e) => {
    if (!isNonCharRestricted) {
      const raw = e.target.value;
      if (raw !== "") {
        const res = validateFieldByType(resolvedPolicy, raw, { required });
        if (!res.ok) {
          reportError(res.error);
        } else {
          reportError("");
        }
      } else if (required && !internalError) {
        const label = rule?.label || "This field";
        reportError(`${label} is required`);
      }
    }
    onBlur?.(e);
  };

  const effectiveMaxLength = maxLength ?? (isNonCharRestricted ? undefined : rule?.max);
  const displayedError = externalError || internalError;
  const displayedHint = !displayedError && showHint ? (hint || rule?.hint) : "";

  const Tag = as === "textarea" ? "textarea" : "input";
  const inputProps = {
    ref,
    ...(as === "input" ? { type } : {}),
    value,
    maxLength: effectiveMaxLength,
    inputMode: as === "textarea" ? undefined : getInputMode(resolvedPolicy, inputMode),
    onBeforeInput: handleBeforeInput,
    onPaste: handlePaste,
    onChange: handleChange,
    onBlur: handleBlur,
    "aria-invalid": displayedError ? "true" : undefined,
    "data-policy-type": resolvedPolicy,
    className: `${className}${displayedError ? " border-red-500 focus:border-red-500" : ""}`,
    required,
    ...rest
  };

  return (
    <div className={containerClassName || "w-full"}>
      <Tag {...inputProps}>{children}</Tag>
      {displayedError ? (
        <p role="alert" data-safe-input-error="true" className="mt-1 text-xs text-red-600 font-medium">
          {displayedError}
        </p>
      ) : displayedHint ? (
        <p className="mt-1 text-[11px] text-slate-400">
          {displayedHint}
        </p>
      ) : null}
    </div>
  );
});

export default SafeInput;
