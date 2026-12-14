import { AlertTriangle, RefreshCw } from "lucide-react";
import { Component, type ErrorInfo, type ReactNode } from "react";

import { Button } from "./kit";

interface AdminErrorBoundaryProps {
  children: ReactNode;
  sectionName?: string;
  fallback?: ReactNode;
  onReset?: () => void;
}

interface AdminErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
  errorInfo: ErrorInfo | null;
}

/** A section's name only when it is words for a person — never an internal id like `orders`. */
const readable = (name: string | undefined) => (name && /[؀-ۿ]/.test(name) ? name : undefined);

/**
 * Keeps one broken screen from taking the whole admin down: the shell, the
 * navigation and every other screen keep working, and this one says so and
 * offers to try again.
 *
 * Moving to another screen clears the error by itself (the dashboard passes
 * the screen as `sectionName`), so a crash on one screen does not follow the
 * admin to the next.
 */
export class AdminErrorBoundary extends Component<
  AdminErrorBoundaryProps,
  AdminErrorBoundaryState
> {
  constructor(props: AdminErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      error: null,
      errorInfo: null,
    };
  }

  static getDerivedStateFromError(error: Error): Partial<AdminErrorBoundaryState> {
    return { hasError: true, error };
  }

  override componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    this.setState({ errorInfo });
    // Internal diagnostic log (developer console only)
    console.error(`[AdminErrorBoundary:${this.props.sectionName || "Section"}]`, {
      message: error?.message,
      stack: error?.stack,
      componentStack: errorInfo?.componentStack,
    });
  }

  override componentDidUpdate(previous: AdminErrorBoundaryProps) {
    if (this.state.hasError && previous.sectionName !== this.props.sectionName) {
      this.setState({ hasError: false, error: null, errorInfo: null });
    }
  }

  handleReset = () => {
    this.setState({ hasError: false, error: null, errorInfo: null });
    this.props.onReset?.();
  };

  override render() {
    if (!this.state.hasError) return this.props.children;
    if (this.props.fallback) return this.props.fallback;

    const name = readable(this.props.sectionName);

    return (
      <div
        role="alert"
        dir="rtl"
        className="mx-auto flex max-w-[560px] flex-col items-center gap-3 rounded-xl border border-border bg-card px-5 py-10 text-center"
      >
        <span className="grid h-11 w-11 place-items-center rounded-full bg-[var(--adm-danger-tint)] text-[var(--adm-danger-ink)]">
          <AlertTriangle className="h-5 w-5" aria-hidden="true" />
        </span>
        <h2 className="text-[16px] font-extrabold text-foreground">
          {name ? `تعذّر عرض «${name}».` : "تعذّر عرض هذه الشاشة."}
        </h2>
        <p className="max-w-[400px] text-[13.5px] leading-relaxed text-muted-foreground">
          بقية لوحة الإدارة تعمل. أعد المحاولة، أو انتقل إلى شاشة أخرى من القائمة.
        </p>
        <Button variant="secondary" icon={RefreshCw} onClick={this.handleReset}>
          إعادة المحاولة
        </Button>

        {process.env.NODE_ENV !== "production" && this.state.error ? (
          <details
            dir="ltr"
            className="mt-2 w-full overflow-x-auto rounded-lg bg-muted p-3 text-start font-mono text-[12px] text-muted-foreground"
          >
            <summary className="cursor-pointer font-sans font-bold text-foreground">
              تفاصيل للمطوّر
            </summary>
            <p className="mt-2 font-bold text-[var(--adm-danger-ink)]">
              {this.state.error.toString()}
            </p>
            <pre className="whitespace-pre-wrap text-[11px]">{this.state.error.stack}</pre>
            {this.state.errorInfo?.componentStack ? (
              <pre className="mt-2 whitespace-pre-wrap text-[10.5px]">
                {this.state.errorInfo.componentStack}
              </pre>
            ) : null}
          </details>
        ) : null}
      </div>
    );
  }
}
