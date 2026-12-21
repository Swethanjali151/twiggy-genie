import { AppError } from "@/lib/errors";
import type { OrderStatus } from "@/server/policy/types";

export const ORDER_LIFECYCLE: readonly OrderStatus[] = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
];

// Contract: cancel allowed ONLY in PLACED and ACCEPTED.
const CANCELLABLE_STATUSES: ReadonlySet<OrderStatus> = new Set([
  "PLACED",
  "ACCEPTED",
]);

export function getSimSpeed(): number {
  const raw = Number(process.env.SIM_SPEED);
  return Number.isFinite(raw) && raw > 0 ? raw : 1;
}

export function canCancelOrder(status: OrderStatus): boolean {
  return CANCELLABLE_STATUSES.has(status);
}

export function assertOrderCancellable(status: OrderStatus): void {
  if (!canCancelOrder(status)) {
    throw new AppError(
      "CANNOT_CANCEL",
      `Order cannot be cancelled while in status ${status}.`,
      "Orders can only be cancelled in PLACED or ACCEPTED status.",
    );
  }
}

export interface SimulationSchedule {
  acceptedAtMs: number;
  preparingAtMs: number;
  outForDeliveryAtMs: number;
  deliveredAtMs: number;
}

/**
 * Pure schedule builder driven by placed_at, prepMinutes, travelMinutes, and SIM_SPEED:
 * - PLACED -> ACCEPTED after 20s / SIM_SPEED
 * - ACCEPTED -> PREPARING after 40s / SIM_SPEED
 * - PREPARING -> OUT_FOR_DELIVERY after prep_time / SIM_SPEED (min 40s)
 * - OUT_FOR_DELIVERY -> DELIVERED after (prep_time + travel_time) / SIM_SPEED
 */
export function buildSimulationSchedule(
  placedAt: Date,
  prepMinutes: number = 15,
  travelMinutes: number = 10,
  simSpeed: number = getSimSpeed(),
): SimulationSchedule {
  const speed = Math.max(0.01, simSpeed);
  const t0 = placedAt.getTime();
  const acceptedOffset = (20 * 1000) / speed;
  const preparingOffset = (40 * 1000) / speed;
  const prepOffset = (Math.max(1, prepMinutes) * 60 * 1000) / speed;
  const outOffset = Math.max(preparingOffset + 1000 / speed, prepOffset);
  const travelOffset = (Math.max(1, travelMinutes) * 60 * 1000) / speed;
  const deliveredOffset = outOffset + travelOffset;

  return {
    acceptedAtMs: t0 + acceptedOffset,
    preparingAtMs: t0 + preparingOffset,
    outForDeliveryAtMs: t0 + outOffset,
    deliveredAtMs: t0 + deliveredOffset,
  };
}

/**
 * Pure function computing simulated order status at `now`.
 */
export function simulateOrderStatus(
  currentStatus: OrderStatus,
  placedAt: Date,
  now: Date = new Date(),
  options?: { prepMinutes?: number; travelMinutes?: number; simSpeed?: number },
): OrderStatus {
  if (currentStatus === "CANCELLED" || currentStatus === "DELIVERED") {
    return currentStatus;
  }
  const schedule = buildSimulationSchedule(
    placedAt,
    options?.prepMinutes,
    options?.travelMinutes,
    options?.simSpeed,
  );
  const t = now.getTime();
  if (t >= schedule.deliveredAtMs) return "DELIVERED";
  if (t >= schedule.outForDeliveryAtMs) return "OUT_FOR_DELIVERY";
  if (t >= schedule.preparingAtMs) return "PREPARING";
  if (t >= schedule.acceptedAtMs) return "ACCEPTED";
  return "PLACED";
}

/**
 * Returns any newly reached transitions between currentStatus and target status, with timestamps.
 */
export function getPendingTransitions(
  currentStatus: OrderStatus,
  placedAt: Date,
  now: Date = new Date(),
  options?: { prepMinutes?: number; travelMinutes?: number; simSpeed?: number },
): Array<{ status: OrderStatus; at: Date }> {
  if (currentStatus === "CANCELLED" || currentStatus === "DELIVERED") {
    return [];
  }
  const target = simulateOrderStatus(currentStatus, placedAt, now, options);
  const currentIdx = ORDER_LIFECYCLE.indexOf(currentStatus);
  const targetIdx = ORDER_LIFECYCLE.indexOf(target);
  if (targetIdx <= currentIdx) return [];

  const schedule = buildSimulationSchedule(
    placedAt,
    options?.prepMinutes,
    options?.travelMinutes,
    options?.simSpeed,
  );
  const timestamps: Record<OrderStatus, number> = {
    PLACED: placedAt.getTime(),
    ACCEPTED: schedule.acceptedAtMs,
    PREPARING: schedule.preparingAtMs,
    OUT_FOR_DELIVERY: schedule.outForDeliveryAtMs,
    DELIVERED: schedule.deliveredAtMs,
    CANCELLED: now.getTime(),
  };

  const events: Array<{ status: OrderStatus; at: Date }> = [];
  for (let i = currentIdx + 1; i <= targetIdx; i++) {
    const st = ORDER_LIFECYCLE[i]!;
    events.push({ status: st, at: new Date(timestamps[st]) });
  }
  return events;
}

export function computeRemainingEtaMinutes(
  status: OrderStatus,
  placedAt: Date,
  etaMinutes: number,
  now: Date = new Date(),
  simSpeed: number = getSimSpeed(),
): number {
  if (status === "DELIVERED" || status === "CANCELLED") return 0;
  const elapsedMinutes =
    (Math.max(0, now.getTime() - placedAt.getTime()) / 60_000) * simSpeed;
  return Math.max(1, Math.ceil(etaMinutes - elapsedMinutes));
}
