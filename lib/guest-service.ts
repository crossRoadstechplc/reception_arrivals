import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { isISODate, officeTodayISO, toDateOnly } from "@/lib/dates";
import { notifyInviteesAdded } from "@/lib/notify";
import { canEditGuest, canManageFloor, floorRoleOf, type AppUser } from "@/lib/permissions";
import { notifyGuestsChanged } from "@/lib/realtime";
import {
  releaseGuestBooking,
  restoreGuestBooking,
  roomBookingAvailable,
  roomBookingOn,
  roomsForDay,
  syncGuestBooking,
  type BookingWanted,
} from "@/lib/room-booking";
import { OTHER_HOST, type ActionResult, type BookingOutcome, type RoomOption } from "@/lib/types";
import { blankToNull, firstIssue, guestInputSchema } from "@/lib/validators";

/**
 * Floor-side guest rules, shared by the website's server actions and the
 * mobile app's API so both behave exactly the same.
 */

export type SaveGuestInput = {
  id?: string;
  floorId: string;
  visitDate: string;
  guestName: string;
  company?: string;
  hostUserId?: string;
  hostName?: string;
  expectedArrival?: string;
  notes?: string;
  licensePlate?: string;
  vehicle?: string;
  /** VIP guest. Omit to leave as is. */
  isVip?: boolean;
  /** "Also notify": colleagues on the floor to tell about the visit. Omit to leave as is. */
  notifyUserIds?: string[];
  /** Meeting room: details to book, null for no room, omit to keep any booking in step with the visit. */
  booking?: BookingWanted | null;
};

/** The guest is already saved here, so a booking problem must never become a save error. */
async function bookingStep(step: () => Promise<BookingOutcome | undefined>): Promise<BookingOutcome | undefined> {
  try {
    return await step();
  } catch (error) {
    console.error("Room booking step failed", error);
    return { kind: "failed", message: "The guest was saved, but the room could not be booked because of a server problem." };
  }
}

export async function refreshBoards() {
  revalidatePath("/reception");
  revalidatePath("/floor");
  try {
    await notifyGuestsChanged();
  } catch (error) {
    console.error("Reception realtime notify failed", error);
  }
}

export async function saveGuestAs(user: AppUser, input: SaveGuestInput): Promise<ActionResult> {
  if (user.role !== "FLOOR_STAFF" && user.role !== "SUPER_ADMIN") {
    return { ok: false, error: "You cannot edit guest lists." };
  }

  const parsed = guestInputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  if (!isISODate(parsed.data.visitDate)) {
    return { ok: false, error: "Choose a valid date." };
  }

  const floorRole = floorRoleOf(user, parsed.data.floorId);
  if (!floorRole) return { ok: false, error: "You are not on that floor." };

  const floor = await db.floor.findFirst({ where: { id: parsed.data.floorId, active: true } });
  if (!floor) return { ok: false, error: "That floor is not active." };

  // Work out who the host is.
  let hostUserId: string | null;
  let hostName: string;
  if (floorRole === "MEMBER") {
    // Members only ever add their own guests.
    hostUserId = user.id;
    hostName = user.name || user.email || "Host";
  } else if (parsed.data.hostUserId && parsed.data.hostUserId !== OTHER_HOST) {
    const host =
      parsed.data.hostUserId === user.id
        ? user
        : (
            await db.floorAssignment.findUnique({
              where: { userId_floorId: { userId: parsed.data.hostUserId, floorId: floor.id } },
              include: { user: true },
            })
          )?.user;
    if (!host?.active) return { ok: false, error: "That host is not on this floor." };
    hostUserId = host.id;
    hostName = host.name || host.email || "Host";
  } else {
    const typed = parsed.data.hostName?.trim() ?? "";
    if (typed.length < 2) return { ok: false, error: "Enter the host's name." };
    hostUserId = null;
    hostName = typed;
  }

  const data = {
    floorId: floor.id,
    visitDate: toDateOnly(parsed.data.visitDate),
    guestName: parsed.data.guestName,
    company: blankToNull(parsed.data.company),
    hostUserId,
    hostName,
    expectedArrival: blankToNull(parsed.data.expectedArrival),
    notes: blankToNull(parsed.data.notes),
    // Plates are stored in capitals so they read the same on every screen.
    licensePlate: blankToNull(parsed.data.licensePlate?.toUpperCase().replace(/\s+/g, " ")),
    vehicle: blankToNull(parsed.data.vehicle),
    // Left out by older app versions: keep whatever is saved.
    ...(parsed.data.isVip !== undefined ? { isVip: parsed.data.isVip } : {}),
  };

  let guestId: string;
  if (input.id) {
    const existing = await db.guest.findUnique({ where: { id: input.id } });
    if (!existing || !canEditGuest(user, existing)) {
      return { ok: false, error: "Guest not found." };
    }
    if (existing.status === "CLEARED") {
      return { ok: false, error: "Reception already cleared this guest." };
    }
    await db.guest.update({ where: { id: existing.id }, data });
    guestId = existing.id;
  } else {
    guestId = (
      await db.guest.create({
        data: { ...data, createdById: user.id, status: "EXPECTED" },
      })
    ).id;
  }

  // "Also notify": keep only active people on this floor, never the host.
  let added: string[] = [];
  if (parsed.data.notifyUserIds) {
    const wanted = [...new Set(parsed.data.notifyUserIds)].filter((id) => id !== hostUserId);
    const allowed = wanted.length
      ? (
          await db.floorAssignment.findMany({
            where: { floorId: floor.id, userId: { in: wanted }, user: { active: true } },
            select: { userId: true },
          })
        ).map((a) => a.userId)
      : [];
    const current = (await db.guestInvitee.findMany({ where: { guestId }, select: { userId: true } })).map((i) => i.userId);
    added = allowed.filter((id) => !current.includes(id));
    const removed = current.filter((id) => !allowed.includes(id));
    if (removed.length) await db.guestInvitee.deleteMany({ where: { guestId, userId: { in: removed } } });
    if (added.length) {
      await db.guestInvitee.createMany({
        data: added.map((userId) => ({ guestId: guestId!, userId, invitedById: user.id })),
        skipDuplicates: true,
      });
    }
  } else if (hostUserId) {
    // The host can't also be on the notify list.
    await db.guestInvitee.deleteMany({ where: { guestId, userId: hostUserId } });
  }

  const booking = await bookingStep(() => syncGuestBooking(guestId, parsed.data.booking));

  await refreshBoards();

  // Tell newly added people about the visit (not for past dates).
  if (added.length && parsed.data.visitDate >= officeTodayISO()) {
    const id = guestId;
    const by = user.name || user.email || "A colleague";
    after(() => notifyInviteesAdded(id, added, by));
  }
  return { ok: true, booking };
}

/** Meeting rooms and their taken times, for the guest form. */
export async function roomsForFormAs(
  user: AppUser,
  input: { floorId: string; date: string; guestId?: string },
): Promise<{ ok: true; rooms: RoomOption[] } | { ok: false; error: string }> {
  if (!floorRoleOf(user, input.floorId)) return { ok: false, error: "You are not on that floor." };
  if (!isISODate(input.date)) return { ok: false, error: "Choose a valid date." };
  const floor = await db.floor.findFirst({ where: { id: input.floorId, active: true } });
  if (!floor || !roomBookingOn(floor)) return { ok: false, error: "Room booking is turned off for this floor." };
  // When editing, the guest's own booking doesn't count as taken.
  const guest = input.guestId ? await db.guest.findUnique({ where: { id: input.guestId } }) : null;
  const own = guest && canEditGuest(user, guest) ? guest.bookingId : null;
  try {
    return { ok: true, rooms: await roomsForDay(input.date, own) };
  } catch (error) {
    console.error("Meeting rooms could not be loaded", error);
    return { ok: false, error: "Meeting rooms can't be loaded right now because of a server problem." };
  }
}

/** The floor admin's switch for offering room booking on the guest form. */
export async function setRoomBookingAs(user: AppUser, floorId: string, enabled: boolean): Promise<ActionResult> {
  if (!canManageFloor(user, floorId)) return { ok: false, error: "Only a floor admin can change this." };
  const floor = await db.floor.findFirst({ where: { id: floorId, active: true } });
  if (!floor) return { ok: false, error: "That floor is not active." };
  if (!roomBookingAvailable(floor)) return { ok: false, error: "This floor isn't connected to a booking system yet." };
  await db.floor.update({ where: { id: floor.id }, data: { roomBookingEnabled: enabled } });
  revalidatePath("/floor");
  revalidatePath("/floor/calendar");
  revalidatePath("/floor/team");
  return { ok: true, notice: enabled ? "Room booking is on" : "Room booking is off" };
}

export async function setFloorGuestStatusAs(
  user: AppUser,
  guestId: string,
  status: "EXPECTED" | "CANCELLED",
): Promise<ActionResult> {
  if (user.role !== "FLOOR_STAFF" && user.role !== "SUPER_ADMIN") return { ok: false, error: "You cannot edit guest lists." };
  const guest = await db.guest.findUnique({ where: { id: guestId } });
  if (!guest || !canEditGuest(user, guest)) {
    return { ok: false, error: "Guest not found." };
  }
  if (guest.status === "CLEARED") {
    return { ok: false, error: "Reception already cleared this guest." };
  }
  await db.guest.update({ where: { id: guest.id }, data: { status } });
  const booking = await bookingStep(() =>
    status === "CANCELLED" ? releaseGuestBooking(guest.id) : restoreGuestBooking(guest.id),
  );
  await refreshBoards();
  return { ok: true, booking };
}

/** Permanently removes a cancelled or no-show guest. Cleared guests stay as a record. */
export async function deleteGuestAs(user: AppUser, guestId: string): Promise<ActionResult> {
  if (user.role !== "FLOOR_STAFF" && user.role !== "SUPER_ADMIN") return { ok: false, error: "You cannot edit guest lists." };
  const guest = await db.guest.findUnique({ where: { id: guestId } });
  if (!guest || !canEditGuest(user, guest)) {
    return { ok: false, error: "Guest not found." };
  }
  if (guest.status !== "CANCELLED" && guest.status !== "NO_SHOW") {
    return { ok: false, error: "Cancel the visit first, then delete it." };
  }
  await bookingStep(() => releaseGuestBooking(guest.id));
  await db.guest.delete({ where: { id: guest.id } });
  await refreshBoards();
  return { ok: true };
}
