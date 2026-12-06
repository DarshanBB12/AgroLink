import { describe, expect, it, vi, beforeEach } from "vitest";
import { act, screen, waitFor, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AgriSakhiWidget } from "./AgriSakhiWidget";
import { renderApp } from "@/test/render";
import { signInAs } from "@/test/authMock";
import api from "@/lib/api";

vi.mock("@/contexts/AuthContext", async () => (await import("@/test/authMock")).authModule);
vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    ...actual,
    default: {
      get: vi.fn(),
      post: vi.fn(),
      put: vi.fn(),
      delete: vi.fn(),
    },
  };
});

const mockedApi = api as unknown as {
  get: ReturnType<typeof vi.fn>;
  post: ReturnType<typeof vi.fn>;
  put: ReturnType<typeof vi.fn>;
  delete: ReturnType<typeof vi.fn>;
};

describe("AgriSakhiWidget", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.removeItem("agrolink_agrisakhi_fab_pos");
    signInAs("farmer");
    mockedApi.get.mockImplementation(async (url: string) => {
      if (url === "/assistant/status") {
        return {
          data: {
            success: true,
            data: {
              online: true,
              dbConnected: true,
              assistantName: "AgriSakhi",
              aiConfigured: true,
              provider: "gemini",
              model: "gemini-2.5-flash",
              supportedLanguages: ["en", "kn", "hi", "te", "ta"],
              historyOptIn: true,
            },
          },
        };
      }
      if (url === "/assistant/history") {
        return { data: { success: true, historyOptIn: true, conversationId: null, data: [] } };
      }
      if (url === "/assistant/conversations") {
        return { data: { success: true, historyOptIn: true, data: [] } };
      }
      return { data: { success: true, data: [] } };
    });

    mockedApi.post.mockResolvedValue({
      data: {
        success: true,
        data: {
          id: "bot-1",
          conversationId: "conv-1",
          role: "assistant",
          text: "For red soil with limited water, Ragi and Red Gram are suitable dryland options.",
          speechText: "For red soil with limited water, Ragi and Red Gram are suitable dryland options.",
          language: "en",
          intent: "chat",
          provider: "gemini",
          model: "gemini-2.5-flash",
          suggestions: ["How much water does it need?"],
          createdAt: new Date().toISOString(),
        },
      },
    });
  });

  it("renders floating Ask AgriSakhi button, opens chat panel with suggested questions, sends message, and starts new chat", async () => {
    const user = userEvent.setup();
    renderApp(
      <TooltipProvider>
        <AgriSakhiWidget />
      </TooltipProvider>
    );

    const fab = screen.getByTestId("agrisakhi-fab");
    expect(fab).toBeInTheDocument();

    await user.click(fab);

    const panel = await screen.findByTestId("agrisakhi-panel");
    expect(panel).toBeInTheDocument();
    expect(screen.getByText(/Namaskara! I'm AgriSakhi/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Which crop is suitable for my land?" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Find fertilizer shops near me." })).toBeInTheDocument();

    const input = screen.getByLabelText("Message AgriSakhi");
    await user.type(input, "I have red soil and limited water");
    await user.click(screen.getByRole("button", { name: "Send message" }));

    await waitFor(() => {
      expect(mockedApi.post).toHaveBeenCalledWith(
        "/assistant/chat",
        expect.objectContaining({ message: "I have red soil and limited water" })
      );
      expect(screen.getByText(/Ragi and Red Gram/i)).toBeInTheDocument();
    });

    await user.click(screen.getByTestId("agrisakhi-new-chat"));
    expect(screen.queryByText(/Ragi and Red Gram/i)).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Close AgriSakhi" }));
    expect(screen.queryByTestId("agrisakhi-panel")).not.toBeInTheDocument();
  });

  it("displays an honest error bubble with Retry when the AI backend fails instead of fake answers", async () => {
    mockedApi.post.mockRejectedValueOnce({
      isAxiosError: true,
      response: {
        status: 503,
        data: {
          success: false,
          code: "AI_NOT_CONFIGURED",
          message: "AgriSakhi AI model is currently disconnected.",
        },
      },
    });

    const user = userEvent.setup();
    renderApp(
      <TooltipProvider>
        <AgriSakhiWidget />
      </TooltipProvider>
    );

    await user.click(screen.getByTestId("agrisakhi-fab"));
    const input = await screen.findByLabelText("Message AgriSakhi");
    await user.type(input, "Hello AgriSakhi");
    await user.click(screen.getByRole("button", { name: "Send message" }));

    await waitFor(() => {
      expect(screen.getByText(/AgriSakhi AI model is currently disconnected/i)).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /Retry/i })).toBeInTheDocument();
    });
  });

  it("supports dragging the floating circle and open chat panel without misfiring clicks", async () => {
    const dispatchPointer = (
      target: EventTarget,
      type: "pointerdown" | "pointermove" | "pointerup",
      clientX = 0,
      clientY = 0
    ) => {
      const ev = new MouseEvent(type, {
        bubbles: true,
        cancelable: true,
        clientX,
        clientY,
        button: 0,
      });
      Object.defineProperty(ev, "pointerType", { value: "mouse" });
      act(() => {
        target.dispatchEvent(ev);
      });
    };

    const user = userEvent.setup();
    renderApp(
      <TooltipProvider>
        <AgriSakhiWidget />
      </TooltipProvider>
    );

    const wrapper = screen.getByTestId("agrisakhi-fab-wrapper");
    const fab = screen.getByTestId("agrisakhi-fab");

    dispatchPointer(wrapper, "pointerdown", 20, 20);
    dispatchPointer(window, "pointermove", 180, 140);
    dispatchPointer(window, "pointerup", 180, 140);

    expect(wrapper.style.left).toBe("160px");
    expect(wrapper.style.top).toBe("120px");
    expect(window.localStorage.getItem("agrolink_agrisakhi_fab_pos")).toBe(JSON.stringify({ x: 160, y: 120 }));

    // Simulated click immediately after a drag (>6px) should reset drag flag and not open panel
    fireEvent.click(fab);
    expect(screen.queryByTestId("agrisakhi-panel")).not.toBeInTheDocument();

    // Subsequent normal click opens the chat panel
    await user.click(fab);
    const panel = await screen.findByTestId("agrisakhi-panel");
    const header = screen.getByTestId("agrisakhi-panel-header");

    dispatchPointer(header, "pointerdown", 50, 50);
    dispatchPointer(window, "pointermove", 200, 120);
    dispatchPointer(window, "pointerup", 200, 120);

    expect(panel.style.left).toBe("150px");
    expect(panel.style.top).toBe("70px");
  });
});
