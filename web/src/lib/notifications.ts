import { PLACE_CATEGORIES, type Place } from '../types/place';

export type PlaceNotificationEventType = 'pending_submission' | 'new_place';

export interface PlaceNotificationPayload {
  eventType: PlaceNotificationEventType;
  place: Place;
  gpsAccuracyM?: number | null;
}

/**
 * Format a clean Telegram notification message for new places or pending submissions.
 */
export function formatTelegramAlertText(
  payload: PlaceNotificationPayload,
): string {
  const { eventType, place, gpsAccuracyM } = payload;
  const header =
    eventType === 'pending_submission'
      ? "🟡 [SolBia's Maps] Có địa điểm CHỜ DUYỆT mới"
      : "🟢 [SolBia's Maps] Có địa điểm MỚI được thêm";

  const catLabel = PLACE_CATEGORIES[place.category]?.shortLabel ?? place.category;
  const primLink = place.segmentLinks[0];
  const segmentLine = primLink
    ? `${primLink.streetName || 'Đoạn chưa đặt tên'} (~${Math.round(primLink.distanceM)} m)`
    : 'Chưa xác định';

  const lines = [
    header,
    `• Tên: ${place.name} (${catLabel})`,
    `• Địa chỉ: ${place.addressText || 'Chưa nhập'}`,
    `• Đoạn đường: ${segmentLine}`,
    `• Tọa độ: ${place.lat.toFixed(6)}, ${place.lng.toFixed(6)}`,
    `• Người tạo: ${place.createdByName || place.createdByEmail || 'Chưa ghi nhận'}`,
  ];

  if (gpsAccuracyM != null) {
    lines.push(`• Sai số GPS: ±${gpsAccuracyM} m`);
  }
  lines.push(`• Mở quản trị: https://voanhkhoa2507.github.io/food-map/#/admin`);
  return lines.join('\n');
}

/**
 * Future-ready webhook dispatcher (e.g. Cloudflare Worker / Apps Script forwarding to Telegram Bot API
 * so bot tokens are never exposed in public client bundles). Non-blocking on errors.
 */
export async function notifyNewPlaceEvent(
  payload: PlaceNotificationPayload,
): Promise<boolean> {
  const webhookUrl = import.meta.env.VITE_TELEGRAM_WEBHOOK_URL;
  if (!webhookUrl) return false;

  try {
    const res = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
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
    return res.ok;
  } catch {
    return false;
  }
}
