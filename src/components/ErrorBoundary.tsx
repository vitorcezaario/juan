import { Component, type ErrorInfo, type ReactNode } from 'react';
import { SketchBox } from './SketchPrimitives';
import { FIREBASE_PROJECT_ID, FIRESTORE_DATABASE_ID } from '../lib/firebase';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
  isQuotaError: boolean;
}

export class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = {
    hasError: false,
    message: '',
    isQuotaError: false,
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    const raw = error.message || 'Erro inesperado na aplicação.';
    const isQuotaError = raw.toLowerCase().includes('quota exceeded');

    let friendlyMessage = 'Algo saiu do esperado ao carregar os dados.';
    if (isQuotaError) {
      friendlyMessage =
        'O limite diário gratuito de leituras do Firestore foi atingido. A cota reinicia automaticamente amanhã.';
    } else if (raw.toLowerCase().includes('permission')) {
      friendlyMessage =
        'Acesso negado pelas regras de segurança do banco de dados.';
    }

    return {
      hasError: true,
      message: friendlyMessage,
      isQuotaError,
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('ErrorBoundary capturou erro:', error, info.componentStack);
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const upgradeUrl = `https://console.firebase.google.com/project/${FIREBASE_PROJECT_ID}/firestore/databases/${FIRESTORE_DATABASE_ID}/data?openUpgradeDialog=true`;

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
            {this.state.isQuotaError && (
              <a
                href={upgradeUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs underline underline-offset-4 text-[var(--page-accent)]"
              >
                Ver detalhes de cota no console do Firebase
              </a>
            )}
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
