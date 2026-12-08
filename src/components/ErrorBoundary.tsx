import { Component, type ErrorInfo, type ReactNode } from 'react';
import { SketchBox } from './SketchPrimitives';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = {
    hasError: false,
    message: '',
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    const raw = error.message || 'Erro inesperado na aplicação.';
    let friendlyMessage = 'Algo saiu do esperado ao carregar os dados.';
    if (raw.toLowerCase().includes('sessão') || raw.toLowerCase().includes('401')) {
      friendlyMessage = 'Sua sessão expirou. Recarregue e faça login novamente.';
    }
    return {
      hasError: true,
      message: friendlyMessage,
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('ErrorBoundary capturou erro:', error, info.componentStack);
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="flex min-h-dvh w-full items-center justify-center bg-[var(--page-bg)] px-6 py-10 text-[var(--page-ink)]">
        <div className="w-full max-w-[440px]">
          <SketchBox
            variant="a"
            doubleFrame
            crosshatchShadow
            contentClassName="flex flex-col items-center gap-4 p-7 text-center"
          >
            <h1 className="font-sketch text-2xl text-[var(--page-ink)]">
              ops, algo travou
            </h1>
            <p className="text-sm leading-relaxed text-[var(--page-ink-soft)]">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="font-sketch mt-1 cursor-pointer border border-[var(--page-ink)] px-5 py-2 text-base text-[var(--page-ink)] transition-colors hover:bg-[var(--page-hover-tint)]"
            >
              recarregar página
            </button>
          </SketchBox>
        </div>
      </div>
    );
  }
}
