"use client";

import { Component, startTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { GlassPanel } from "@/shared/admin/components/glass";

interface BoundaryProps {
  title: string;
  className?: string;
  onRetry: () => void;
  children: ReactNode;
}

class Boundary extends Component<BoundaryProps, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.error(`[Today] ${this.props.title} didn't load:`, error);
  }

  retry = () => {
    startTransition(() => {
      this.props.onRetry();
      this.setState({ failed: false });
    });
  };

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <GlassPanel title={this.props.title} className={this.props.className}>
        <button
          type="button"
          onClick={this.retry}
          className="inline-flex h-9 items-center gap-1.5 self-start rounded-full bg-glass-inset px-4 text-sm text-muted-foreground transition-colors hover:text-foreground"
        >
          Couldn&apos;t load this ·<span className="font-semibold text-foreground">Retry</span>
        </button>
      </GlassPanel>
    );
  }
}

/**
 * One block of Today: if its read fails, it says so with a Retry pill and the
 * other blocks still render (PORTALS 9.1, States). Retry reads the page again.
 */
export function BlockBoundary({
  title,
  className,
  children,
}: {
  title: string;
  className?: string;
  children: ReactNode;
}) {
  const router = useRouter();
  return (
    <Boundary title={title} className={className} onRetry={() => router.refresh()}>
      {children}
    </Boundary>
  );
}
