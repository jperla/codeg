import { beforeEach, describe, expect, it, vi } from "vitest"
import { acpConnect } from "./api"

const { call } = vi.hoisted(() => ({ call: vi.fn() }))
vi.mock("@/lib/transport", () => ({
  getTransport: () => ({ call }),
}))

/** The calls made of one command: what was sent, and how. */
const callsOf = (command: string) =>
  call.mock.calls.filter(([name]) => name === command)

const connect = (signal: AbortSignal, requestId = "r-1") =>
  acpConnect("codex", "/repo", "s-1", null, null, 7, null, {
    requestId,
    signal,
  })

describe("asking for a connection", () => {
  beforeEach(() => {
    call.mockReset().mockResolvedValue("c-1")
  })

  it("names the connect, so that it can be asked for again", async () => {
    const { signal } = new AbortController()

    await expect(connect(signal)).resolves.toBe("c-1")

    expect(call).toHaveBeenCalledExactlyOnceWith(
      "acp_connect",
      expect.objectContaining({ requestId: "r-1", conversationId: 7 }),
      expect.objectContaining({ untilAnswered: true, signal })
    )
  })

  it("names each connect of its own when the caller does not", async () => {
    await acpConnect("codex")
    await acpConnect("codex")

    const [first, second] = callsOf("acp_connect").map(
      ([, args]) => args.requestId
    )
    expect(first).toBeTruthy()
    expect(second).not.toBe(first)
  })

  it("waits for an agent that takes long to start", async () => {
    call
      .mockResolvedValueOnce({ starting: true })
      .mockResolvedValueOnce({ starting: true })

    await expect(connect(new AbortController().signal)).resolves.toBe("c-1")

    const asked = callsOf("acp_connect").map(([, args]) => args.requestId)
    expect(asked).toEqual(["r-1", "r-1", "r-1"])
  })

  it("tells the server when the connection is no longer wanted", async () => {
    const stop = new AbortController()
    call.mockImplementation(async (command: string) => {
      if (command !== "acp_connect") return true
      stop.abort()
      throw stop.signal.reason
    })

    await expect(connect(stop.signal)).rejects.toBe(stop.signal.reason)

    expect(callsOf("acp_abandon_connect")).toEqual([
      [
        "acp_abandon_connect",
        { requestId: "r-1" },
        expect.objectContaining({ untilAnswered: true }),
      ],
    ])
  })

  it("leaves a connect the server refused at that", async () => {
    const refused = { code: "not_found", message: "Codex is not installed" }
    call.mockRejectedValue(refused)

    await expect(connect(new AbortController().signal)).rejects.toBe(refused)

    expect(call).toHaveBeenCalledTimes(1)
  })
})
