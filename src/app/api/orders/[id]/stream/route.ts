import { requireUser } from "@/server/auth";
import { jsonError } from "@/server/http";
import { trackOrder } from "@/server/services/commerce";

export const maxDuration = 60;

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const user = await requireUser(request);
    const { id } = await context.params;
    // Validate ownership & existence upfront so 404 returns as proper HTTP status.
    const initial = await trackOrder(user, { order_id: id });

    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      async start(controller) {
        let lastStatus = "";
        const send = (payload: unknown) => {
          controller.enqueue(
            encoder.encode(`data: ${JSON.stringify(payload)}\n\n`),
          );
        };

        try {
          send(initial);
          lastStatus = initial.status;

          if (lastStatus === "DELIVERED" || lastStatus === "CANCELLED") {
            controller.close();
            return;
          }

          const maxTicks = 25;
          for (let tick = 0; tick < maxTicks; tick++) {
            await new Promise((resolve) => setTimeout(resolve, 2000));
            const current = await trackOrder(user, { order_id: id });
            if (current.status !== lastStatus) {
              lastStatus = current.status;
              send(current);
            }
            if (
              current.status === "DELIVERED" ||
              current.status === "CANCELLED"
            ) {
              break;
            }
          }
        } catch {
          // Stream closed or order unreachable.
        } finally {
          controller.close();
        }
      },
    });

    return new Response(stream, {
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
      },
    });
  } catch (err) {
    return jsonError(err);
  }
}
