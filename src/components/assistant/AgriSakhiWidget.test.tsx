import { describe, expect, it, vi, beforeEach } from "vitest";
import { screen, waitFor } from "@testing-library/react";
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
    signInAs("farmer");
    mockedApi.get.mockImplementation(async (url: string) => {
      if (url === "/assistant/status") {
        return {
          data: {
            success: true,
            data: {
              online: true,
              assistantName: "AgriSakhi",
              aiConfigured: false,
              provider: "extension-engine",
              model: "agronomic-context-v2",
              supportedLanguages: ["en", "kn", "hi", "te", "ta", "ml"],
              historyOptIn: true,
            },
          },
        };
      }
      if (url === "/assistant/history") {
        return { data: { success: true, historyOptIn: true, data: [] } };
      }
      return { data: { success: true, data: [] } };
    });

    mockedApi.post.mockResolvedValue({
      data: {
        success: true,
        data: {
          id: "bot-1",
          role: "assistant",
          text: "For red soil with limited water, Ragi and Red Gram are suitable dryland options.",
          speechText: "For red soil with limited water, Ragi and Red Gram are suitable dryland options.",
          language: "en",
          intent: "chat",
          provider: "extension-engine",
          suggestions: ["How much water does it need?"],
          createdAt: new Date().toISOString(),
        },
      },
    });
  });

  it("renders floating Ask AgriSakhi button and opens chat panel with suggested questions", async () => {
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
    expect(screen.getByRole("button", { name: "Which crop should I grow?" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Find fertilizer shops near me." })).toBeInTheDocument();

    const input = screen.getByLabelText("Message AgriSakhi");
    await user.type(input, "I have red soil and limited water");
    await user.click(screen.getByRole("button", { name: "Send message" }));

    await waitFor(() => {
      expect(mockedApi.post).toHaveBeenCalledWith("/assistant/chat", expect.objectContaining({ message: "I have red soil and limited water" }));
      expect(screen.getByText(/Ragi and Red Gram/i)).toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: "Close AgriSakhi" }));
    expect(screen.queryByTestId("agrisakhi-panel")).not.toBeInTheDocument();
  });
});
