import { Component } from "react";

export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, message: "" };
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      message: error?.message || "An unexpected display error occurred.",
    };
  }

  componentDidCatch(error, info) {
    console.error("OmniWorkforce UI error boundary caught:", error, info);
  }

  handleReload = () => {
    this.setState({ hasError: false, message: "" });
    if (typeof window !== "undefined") {
      window.location.reload();
    }
  };

  render() {
    if (this.state.hasError) {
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

    return this.props.children;
  }
}
