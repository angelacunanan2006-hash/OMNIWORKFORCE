import { Component } from "react";
import { friendlyMessage, UNEXPECTED_MESSAGE } from "../../utils/loadFailure";
import { retryFailedScreens } from "../../utils/lazyScreen";

/**
 * Catches a crash while drawing and shows a plain sentence instead of the browser's own wording.
 * - Default: covers the whole workspace ("Reload Workspace").
 * - `inline`: covers one screen only, so the menu and the top bar stay usable ("Try again"). Changing `resetKey`
 *   (the open screen) clears it, so moving to another screen always works.
 * - `quiet` (for pop-up windows): draws nothing and hands the plain sentence to `onError`, which can show it as a
 *   notice and close the window. The next opening tries to download the window's files again.
 */
export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, message: "" };
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      // The wording of a drawing crash is for programmers, so only the fixed sentences are ever shown.
      message: friendlyMessage(error, UNEXPECTED_MESSAGE, { ownMessage: false }),
    };
  }

  componentDidCatch(error, info) {
    console.error("OmniWorkforce UI error boundary caught:", error, info);
    if (this.props.quiet) {
      retryFailedScreens();
      this.props.onError?.(friendlyMessage(error, UNEXPECTED_MESSAGE, { ownMessage: false }));
    }
  }

  componentDidUpdate(previous) {
    if (this.state.hasError && this.props.inline && previous.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, message: "" });
    }
  }

  handleReload = () => {
    this.setState({ hasError: false, message: "" });
    if (typeof window !== "undefined") {
      window.location.reload();
    }
  };

  handleRetry = () => {
    retryFailedScreens();
    this.setState({ hasError: false, message: "" });
  };

  render() {
    if (!this.state.hasError) return this.props.children;
    if (this.props.quiet) return null;

    if (this.props.inline) {
      return (
        <div
          role="alert"
          style={{
            maxWidth: 460,
            margin: "48px auto",
            padding: 24,
            background: "#ffffff",
            border: "1px solid #e2e8f0",
            borderRadius: 14,
            textAlign: "center",
            fontFamily: "Inter, system-ui, -apple-system, sans-serif",
          }}
        >
          <h2 style={{ margin: "0 0 8px", fontSize: "1.05rem", color: "#0f172a" }}>This screen is not available right now</h2>
          <p style={{ margin: "0 0 16px", fontSize: "0.88rem", color: "#475569", lineHeight: 1.5 }}>{this.state.message}</p>
          <button
            type="button"
            onClick={this.handleRetry}
            style={{
              padding: "9px 18px",
              borderRadius: 8,
              border: "none",
              background: "#2563eb",
              color: "#ffffff",
              fontWeight: 600,
              fontSize: "0.88rem",
              cursor: "pointer",
            }}
          >
            Try again
          </button>
        </div>
      );
    }

    return (
      <div
        role="alert"
        style={{
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: 24,
          background: "#f8fafc",
          fontFamily: "Inter, system-ui, -apple-system, sans-serif",
        }}
      >
        <div
          style={{
            maxWidth: 440,
            width: "100%",
            background: "#ffffff",
            border: "1px solid #e2e8f0",
            borderRadius: 14,
            padding: 28,
            textAlign: "center",
          }}
        >
          <h1 style={{ margin: "0 0 8px", fontSize: "1.18rem", color: "#0f172a" }}>
            Something went wrong in the workspace
          </h1>
          <p style={{ margin: "0 0 18px", fontSize: "0.88rem", color: "#475569", lineHeight: 1.5 }}>
            {this.state.message}
          </p>
          <button
            type="button"
            onClick={this.handleReload}
            style={{
              padding: "9px 18px",
              borderRadius: 8,
              border: "none",
              background: "#2563eb",
              color: "#ffffff",
              fontWeight: 600,
              fontSize: "0.88rem",
              cursor: "pointer",
            }}
          >
            Reload Workspace
          </button>
        </div>
      </div>
    );
  }
}
