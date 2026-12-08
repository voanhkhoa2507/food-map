/**
 * Google Apps Script intermediary webhook for SolBia's Maps -> Telegram Bot API.
 * Deploy as a Web App (Execute as: Me, Who has access: Anyone).
 * Store secrets in Project Settings -> Script Properties:
 *   - TELEGRAM_BOT_TOKEN
 *   - TELEGRAM_CHAT_ID
 */

function doGet() {
  return ContentService.createTextOutput(
    JSON.stringify({ ok: true, service: "SolBia's Maps Telegram Webhook" }),
  ).setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  try {
    var props = PropertiesService.getScriptProperties();
    var botToken = props.getProperty('TELEGRAM_BOT_TOKEN');
    var chatId = props.getProperty('TELEGRAM_CHAT_ID');

    if (!botToken || !chatId) {
      return jsonResponse({
        ok: false,
        error: 'Missing TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID in Script Properties.',
      });
    }

    var rawBody = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    var data = JSON.parse(rawBody);
    var text = data.text || formatFallbackText(data);

    var tgUrl = 'https://api.telegram.org/bot' + botToken + '/sendMessage';
    var response = UrlFetchApp.fetch(tgUrl, {
      method: 'post',
      contentType: 'application/json',
      muteHttpExceptions: true,
      payload: JSON.stringify({
        chat_id: chatId,
        text: text,
        disable_web_page_preview: true,
      }),
    });

    var code = response.getResponseCode();
    var bodyText = response.getContentText();
    if (code < 200 || code >= 300) {
      return jsonResponse({
        ok: false,
        error: 'Telegram API HTTP ' + code + ': ' + bodyText,
      });
    }

    return jsonResponse({ ok: true });
  } catch (err) {
    return jsonResponse({
      ok: false,
      error: err && err.message ? err.message : String(err),
    });
  }
}

function formatFallbackText(data) {
  return [
    "[SolBia's Maps] Thông báo địa điểm",
    '• Tên: ' + (data.placeName || 'Chưa rõ'),
    '• Sự kiện: ' + (data.eventType || 'new_place'),
    '• Người tạo: ' + (data.createdBy || 'Chưa rõ'),
  ].join('\n');
}

function jsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON,
  );
}
