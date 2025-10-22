import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";

interface ParticipantPaymentProps {
  rateioId: string;
  participantId: string;
  /**
   * Base URL for REST API calls. Defaults to the current origin.
   */
  apiBaseUrl?: string;
  /**
   * Optional override for the websocket endpoint. When omitted, the component
   * will attempt to derive it from apiBaseUrl.
   */
  websocketUrl?: string;
}

type PaymentStatus = "PENDING" | "PAID" | "REFUNDED";

type PixKeyType = "cpf" | "cnpj" | "email" | "phone" | "evp" | "unknown";

interface RateioState {
  id: string;
  progress: number;
  deadline?: string | null;
  privacy_mode?: "public" | "private" | "secret";
  participant_status?: PaymentStatus;
  wants_refund?: boolean;
}

interface PaymentIntentResponse {
  qr_code_svg: string;
  copy_paste: string;
  expires_at: string;
}

const COLORS = {
  purple: "#6C5CE7",
  blue: "#0984E3",
  green: "#00B894",
};

const STATUS_COPY: Record<PaymentStatus, { title: string; description: string; color: string }> = {
  PENDING: {
    title: "Estamos quase lá!",
    description: "Faça o Pix quando puder, estamos torcendo por aqui.",
    color: COLORS.purple,
  },
  PAID: {
    title: "Pix recebido com carinho",
    description: "Obrigada pela força! Já está tudo certo por aqui.",
    color: COLORS.green,
  },
  REFUNDED: {
    title: "Pix devolvido com abraço",
    description: "O reembolso foi feito e logo aparece na sua conta.",
    color: COLORS.blue,
  },
};

const detectPixKeyType = (value: string): PixKeyType => {
  const sanitized = value.replace(/[^0-9A-Za-z@.+-]/g, "").trim();

  if (!sanitized) {
    return "unknown";
  }

  if (/^[0-9]{11}$/.test(sanitized)) {
    return "cpf";
  }

  if (/^[0-9]{14}$/.test(sanitized)) {
    return "cnpj";
  }

  if (/^[a-zA-Z0-9_.+-]+@[a-zA-Z0-9-]+\.[a-zA-Z0-9-.]+$/.test(sanitized)) {
    return "email";
  }

  if (/^[0-9]{10,13}$/.test(sanitized)) {
    return "phone";
  }

  if (/^[0-9A-F]{32}$/i.test(sanitized)) {
    return "evp";
  }

  return "unknown";
};

const formatDeadline = (deadline?: string | null): string | null => {
  if (!deadline) {
    return null;
  }

  try {
    const date = new Date(deadline);

    if (Number.isNaN(date.getTime())) {
      return null;
    }

    return new Intl.DateTimeFormat(undefined, {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(date);
  } catch (error) {
    console.warn("Failed to parse deadline", error);
    return null;
  }
};

const ParticipantPayment: React.FC<ParticipantPaymentProps> = ({
  rateioId,
  participantId,
  apiBaseUrl,
  websocketUrl,
}) => {
  const [rateioState, setRateioState] = useState<RateioState | null>(null);
  const [pixKey, setPixKey] = useState<string>("");
  const [pixKeyType, setPixKeyType] = useState<PixKeyType>("unknown");
  const [wantsRefund, setWantsRefund] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [intent, setIntent] = useState<PaymentIntentResponse | null>(null);
  const [copyFeedback, setCopyFeedback] = useState<string | null>(null);
  const pollIntervalRef = useRef<NodeJS.Timeout | null>(null);
  const wsRef = useRef<WebSocket | null>(null);

  const baseUrl = useMemo(
    () => apiBaseUrl ?? (typeof window !== "undefined" ? window.location.origin : ""),
    [apiBaseUrl],
  );
  const deadlineLabel = useMemo(() => formatDeadline(rateioState?.deadline), [rateioState?.deadline]);
  const status = rateioState?.participant_status ?? "PENDING";

  useEffect(() => {
    const controller = new AbortController();

    const fetchState = async () => {
      try {
        const response = await fetch(`${baseUrl}/rateios/${rateioId}`, {
          signal: controller.signal,
        });

        if (!response.ok) {
          throw new Error(`Erro ao carregar rateio: ${response.status}`);
        }

        const data = (await response.json()) as RateioState;
        setRateioState(data);
        setWantsRefund(Boolean(data.wants_refund));
        setIsLoading(false);
        setError(null);
      } catch (err) {
        if (controller.signal.aborted) {
          return;
        }

        console.error(err);
        setError("Não conseguimos carregar agora. Tente de novo?");
        setIsLoading(false);
      }
    };

    fetchState();

    return () => {
      controller.abort();
    };
  }, [baseUrl, rateioId]);

  const refreshState = useCallback(async () => {
    try {
      const response = await fetch(`${baseUrl}/rateios/${rateioId}`);

      if (!response.ok) {
        throw new Error(`Erro ao atualizar rateio: ${response.status}`);
      }

      const data = (await response.json()) as RateioState;
      setRateioState(data);
      setError(null);
    } catch (err) {
      console.error(err);
    }
  }, [baseUrl, rateioId]);

  useEffect(() => {
    if (typeof window === "undefined" || typeof WebSocket === "undefined") {
      if (!pollIntervalRef.current) {
        pollIntervalRef.current = setInterval(refreshState, 5000);
      }
      return () => {
        if (pollIntervalRef.current) {
          clearInterval(pollIntervalRef.current);
          pollIntervalRef.current = null;
        }
      };
    }

    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }

    const inferredWsUrl = websocketUrl ?? baseUrl.replace(/^http/, "ws");

    try {
      const socket = new WebSocket(`${inferredWsUrl}/rateios/${rateioId}/ws`);
      wsRef.current = socket;

      socket.onmessage = (event) => {
        try {
          const payload = JSON.parse(event.data);
          if (payload.type === "payment_update" && payload.progress != null) {
            setRateioState((prev) =>
              prev
                ? {
                    ...prev,
                    progress: payload.progress,
                    participant_status: payload.participant_status ?? prev.participant_status,
                  }
                : prev,
            );
          }
        } catch (error) {
          console.warn("Could not parse websocket message", error);
        }
      };

      socket.onopen = () => {
        if (pollIntervalRef.current) {
          clearInterval(pollIntervalRef.current);
          pollIntervalRef.current = null;
        }
      };

      socket.onerror = () => {
        socket.close();
      };

      socket.onclose = () => {
        if (!pollIntervalRef.current) {
          pollIntervalRef.current = setInterval(refreshState, 5000);
        }
      };
    } catch (error) {
      console.warn("WebSocket unavailable, falling back to polling", error);
      pollIntervalRef.current = setInterval(refreshState, 5000);
    }

    return () => {
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }

      if (pollIntervalRef.current) {
        clearInterval(pollIntervalRef.current);
        pollIntervalRef.current = null;
      }
    };
  }, [baseUrl, rateioId, refreshState, websocketUrl]);

  useEffect(() => {
    setPixKeyType(detectPixKeyType(pixKey));
  }, [pixKey]);

  const handleSubmit = useCallback(
    async (event: React.FormEvent<HTMLFormElement>) => {
      event.preventDefault();

      if (!pixKey) {
        setError("Conta Pix é obrigatória para continuar.");
        return;
      }

      setIsSubmitting(true);
      setError(null);

      try {
        const response = await fetch(
          `${baseUrl}/rateios/${rateioId}/participants/${participantId}/intent`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              pix_key: pixKey,
              pix_key_type: pixKeyType,
              wants_refund: wantsRefund,
            }),
          },
        );

        if (!response.ok) {
          throw new Error(`Erro ao criar intenção: ${response.status}`);
        }

        const data = (await response.json()) as PaymentIntentResponse;
        setIntent(data);
        setError(null);
        // TODO: Integrar evento de analytics para criação de intenção de pagamento.
      } catch (err) {
        console.error(err);
        setError("Não rolou agora. Vamos tentar de novo juntas?");
        // TODO: Integrar evento de analytics para falha na criação de intenção.
      } finally {
        setIsSubmitting(false);
      }
    },
    [baseUrl, participantId, pixKey, pixKeyType, rateioId, wantsRefund],
  );

  const handleCopy = useCallback(async () => {
    if (!intent?.copy_paste) {
      return;
    }

    if (typeof navigator === "undefined" || !navigator.clipboard?.writeText) {
      setCopyFeedback("Copie manualmente por favor, não deu para automatizar.");
      return;
    }

    try {
      await navigator.clipboard.writeText(intent.copy_paste);
      setCopyFeedback("Chave Pix copiada com amor!");
      setTimeout(() => setCopyFeedback(null), 3000);
      // TODO: Integrar evento de analytics para cópia de Pix.
    } catch (error) {
      console.error(error);
      setCopyFeedback("Não conseguimos copiar. Copie manualmente, por favor?");
    }
  }, [intent?.copy_paste]);

  const rawProgress = rateioState?.progress ?? 0;
  const progressPercent = Math.min(100, Math.max(0, rawProgress > 1 ? rawProgress : rawProgress * 100));

  if (isLoading) {
    return (
      <div style={{ padding: "2rem", color: COLORS.purple }}>
        Carregando com carinho...
      </div>
    );
  }

  if (error && !rateioState) {
    return (
      <div style={{ padding: "2rem", color: COLORS.purple }}>
        {error}
      </div>
    );
  }

  return (
    <div
      style={{
        maxWidth: 480,
        margin: "0 auto",
        padding: "2rem",
        borderRadius: "1.5rem",
        background: "#ffffff",
        boxShadow: "0 24px 48px rgba(108, 92, 231, 0.12)",
        fontFamily: '"Inter", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
        color: "#2d3436",
      }}
    >
      <header style={{ marginBottom: "1.5rem" }}>
        <h2
          style={{
            margin: 0,
            fontSize: "1.5rem",
            fontWeight: 700,
            color: STATUS_COPY[status].color,
          }}
        >
          {STATUS_COPY[status].title}
        </h2>
        <p style={{ margin: "0.5rem 0 0", color: "#636e72" }}>{STATUS_COPY[status].description}</p>
        {deadlineLabel && (
          <p style={{ margin: "0.25rem 0 0", color: COLORS.blue }}>
            Prazo combinado: <strong>{deadlineLabel}</strong>
          </p>
        )}
        {rateioState?.privacy_mode && (
          <p style={{ margin: "0.25rem 0 0", color: "#b2bec3" }}>
            Modo de privacidade: <strong>{rateioState.privacy_mode}</strong>
          </p>
        )}
      </header>

      <div style={{ marginBottom: "1.5rem" }}>
        <div
          style={{
            backgroundColor: "#dfe6e9",
            borderRadius: "999px",
            overflow: "hidden",
            height: 12,
          }}
        >
          <div
            style={{
              width: `${progressPercent}%`,
              background: STATUS_COPY[status].color,
              height: "100%",
              transition: "width 0.4s ease",
            }}
          />
        </div>
        <small style={{ display: "block", marginTop: 8, color: "#636e72" }}>
          Progresso do amor: {progressPercent.toFixed(0)}%
        </small>
      </div>

      <form onSubmit={handleSubmit} style={{ display: "grid", gap: "1rem" }}>
        <label style={{ display: "grid", gap: "0.25rem" }}>
          <span style={{ fontWeight: 600, color: COLORS.purple }}>Sua chave Pix</span>
          <input
            type="text"
            value={pixKey}
            onChange={(event) => setPixKey(event.target.value)}
            placeholder="Digite aqui a chave Pix"
            style={{
              padding: "0.75rem 1rem",
              borderRadius: "0.75rem",
              border: `2px solid ${COLORS.purple}`,
              fontSize: "1rem",
            }}
            disabled={isSubmitting || status !== "PENDING"}
          />
          {pixKeyType !== "unknown" && (
            <small style={{ color: COLORS.blue }}>
              Detectamos como {pixKeyType.toUpperCase()}.
            </small>
          )}
        </label>

        <label
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            backgroundColor: "#f6f7fb",
            borderRadius: "1rem",
            padding: "0.75rem 1rem",
            border: `1px solid ${COLORS.blue}`,
          }}
        >
          <span style={{ color: COLORS.blue }}>Quero reembolso automático</span>
          <input
            type="checkbox"
            role="switch"
            checked={wantsRefund}
            onChange={(event) => setWantsRefund(event.target.checked)}
            disabled={isSubmitting || status !== "PENDING"}
            style={{ width: 24, height: 24 }}
          />
        </label>

        {error && <div style={{ color: "#d63031" }}>{error}</div>}

        <button
          type="submit"
          disabled={isSubmitting || status !== "PENDING"}
          style={{
            background: COLORS.purple,
            color: "#fff",
            border: "none",
            borderRadius: "999px",
            padding: "0.9rem 1.5rem",
            fontSize: "1rem",
            fontWeight: 600,
            cursor: isSubmitting || status !== "PENDING" ? "not-allowed" : "pointer",
            opacity: isSubmitting || status !== "PENDING" ? 0.6 : 1,
            transition: "transform 0.2s ease",
          }}
        >
          {isSubmitting ? "Preparando com carinho..." : "Confirmar Pix"}
        </button>
      </form>

      {intent && (
        <section style={{ marginTop: "2rem", display: "grid", gap: "1rem" }}>
          <div
            style={{
              border: `1px solid ${COLORS.purple}`,
              borderRadius: "1rem",
              padding: "1rem",
              textAlign: "center",
              background: "#f8f6ff",
            }}
            dangerouslySetInnerHTML={{ __html: intent.qr_code_svg }}
          />

          <button
            type="button"
            onClick={handleCopy}
            style={{
              background: COLORS.green,
              color: "#fff",
              border: "none",
              borderRadius: "999px",
              padding: "0.9rem 1.5rem",
              fontSize: "1rem",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            Copiar Pix
          </button>
          {copyFeedback && <small style={{ color: COLORS.green }}>{copyFeedback}</small>}

          <small style={{ color: "#636e72", textAlign: "center" }}>
            QR expira em {new Date(intent.expires_at).toLocaleString()}.
          </small>
        </section>
      )}
    </div>
  );
};

export default ParticipantPayment;
