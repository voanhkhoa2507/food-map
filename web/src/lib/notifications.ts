import { PLACE_CATEGORIES, type Place } from '../types/place';

export type PlaceNotificationEventType =
  | 'pending_submission'
  | 'new_place'
  | 'test';

export interface PlaceNotificationPayload {
  eventType: PlaceNotificationEventType;
  place: Place;
  gpsAccuracyM?: number | null;
}

export function isTelegramWebhookConfigured(): boolean {
  return Boolean(import.meta.env.VITE_TELEGRAM_WEBHOOK_URL?.trim());
}

/**
 * Format a clean Telegram notification message for new places, pending submissions, or connection tests.
 */
export function formatTelegramAlertText(
  payload: PlaceNotificationPayload,
): string {
  const { eventType, place, gpsAccuracyM } = payload;
  const header =
    eventType === 'pending_submission'
      ? "🟡 [SolBia's Maps] Có địa điểm CHỜ DUYỆT mới"
      : eventType === 'test'
        ? "🔔 [SolBia's Maps] Tin nhắn KIỂM TRA kết nối Telegram"
        : "🟢 [SolBia's Maps] Có địa điểm MỚI được thêm";

  const catLabel = PLACE_CATEGORIES[place.category]?.shortLabel ?? place.category;
  const primLink = place.segmentLinks[0];
  const segmentLine = primLink
    ? `${primLink.streetName || 'Đoạn chưa đặt tên'} (~${Math.round(primLink.distanceM)} m)`
    : 'Chưa xác định';
  const coords = `${place.lat.toFixed(6)}, ${place.lng.toFixed(6)}`;
  const mapsUrl = `https://www.google.com/maps?q=${place.lat.toFixed(6)},${place.lng.toFixed(6)}`;

  const lines = [
    header,
    `• Tên: ${place.name} (${catLabel})`,
    `• Địa chỉ: ${place.addressText || 'Chưa nhập'}`,
    `• Đoạn đường: ${segmentLine}`,
    `• Tọa độ: ${coords}`,
    `• Google Maps: ${mapsUrl}`,
    `• Người tạo: ${place.createdByName || place.createdByEmail || 'Chưa ghi nhận'}`,
  ];

  if (gpsAccuracyM != null) {
    lines.push(`• Sai số GPS: ±${gpsAccuracyM} m`);
  }
  lines.push(`• Mở quản trị: https://voanhkhoa2507.github.io/food-map/#/admin`);
  return lines.join('\n');
}

async function postToTelegramWebhook(
  payload: PlaceNotificationPayload,
): Promise<{ ok: boolean; error?: string }> {
  const webhookUrl = import.meta.env.VITE_TELEGRAM_WEBHOOK_URL?.trim();
  if (!webhookUrl) {
    return { ok: false, error: 'Chưa cấu hình VITE_TELEGRAM_WEBHOOK_URL.' };
  }

  try {
    // Use text/plain to avoid CORS OPTIONS preflight rejections on Google Apps Script Web Apps.
    const res = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({
        eventType: payload.eventType,
        cityId: payload.place.cityId,
        placeId: payload.place.id,
        placeName: payload.place.name,
        lat: payload.place.lat,
        lng: payload.place.lng,
        createdBy: payload.place.createdByName || payload.place.createdByEmail,
        text: formatTelegramAlertText(payload),
      }),
    });

    if (!res.ok) {
      return {
        ok: false,
        error: `Webhook trả về HTTP ${res.status}`,
      };
    }

    const text = await res.text();
    if (text) {
      try {
        const parsed = JSON.parse(text) as { ok?: boolean; error?: string };
        if (parsed.ok === false) {
          return {
            ok: false,
            error: parsed.error || 'Webhook báo gửi Telegram thất bại.',
          };
        }
      } catch {
        // Ignore non-JSON plain-text 2xx responses from custom webhooks.
      }
    }

    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error
          ? err.message
          : 'Không thể kết nối tới Telegram webhook.',
    };
  }
}

/**
 * Webhook dispatcher (Google Apps Script / Cloudflare Worker forwarding to Telegram Bot API
 * so bot tokens are never exposed in public client bundles). Non-blocking on errors.
 */
export async function notifyNewPlaceEvent(
  payload: PlaceNotificationPayload,
): Promise<boolean> {
  const result = await postToTelegramWebhook(payload);
  return result.ok;
}

/**
 * Send a sample Telegram alert from the Admin panel to verify end-to-end webhook & bot setup.
 */
export async function sendTestTelegramNotification(
  senderEmail: string,
): Promise<{ ok: boolean; error?: string }> {
  const now = new Date().toISOString();
  const samplePlace: Place = {
    id: `test-${Date.now()}`,
    cityId: 'hue',
    name: "Kiểm tra SolBia's Maps",
    normalizedName: 'kiem tra solbia s maps',
    category: 'food',
    addressText: 'Kinh thành Huế (tin nhắn thử nghiệm)',
    lat: 16.463713,
    lng: 107.590866,
    entranceLat: null,
    entranceLng: null,
    primarySegmentId: '',
    linkedSegmentIds: [],
    streetIds: [],
    segmentLinks: [],
    photos: [],
    shortDesc: '',
    priceRange: '',
    openingHours: '',
    personalNote: '',
    verificationStatus: 'map_checked',
    dataSource: 'admin_test',
    createdByUid: 'admin-test',
    createdByName: senderEmail || 'Quản trị viên',
    createdByEmail: senderEmail,
    revisions: [],
    createdAt: now,
    updatedAt: now,
  };

  return postToTelegramWebhook({
    eventType: 'test',
    place: samplePlace,
  });
}
