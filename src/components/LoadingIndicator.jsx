import React from "react";
import "./LoadingIndicator.css";

/**
 * Shared loading state for Glory pages.
 * Keep the indicator centered in the region whose content is being fetched.
 */
export default function LoadingIndicator({
  label = "Loading…",
  size = "md",
  className = "",
}) {
  return (
    <div className={`glory-loading ${className}`.trim()} role="status" aria-live="polite">
      <span className={`glory-loading-spinner glory-loading-spinner--${size}`} aria-hidden="true" />
      {label ? <span className="glory-loading-label">{label}</span> : null}
      {!label ? <span className="visually-hidden">Loading</span> : null}
    </div>
  );
}
