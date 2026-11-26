# bbb-breakout-plugin

BigBlueButton 3.0 eklentisi. Corpitall'da önceden planlanan alt odaları (oda sayısı ve adları,
kimin hangi odada olduğu, süre ve beş seçenek) toplantı sürerken tek tıkla başlatır.

BBB'nin `create` API'si (`groups`) oda sayısını ve süreyi panele aktarmıyor (3.0 istemcisinde
2 oda / 15 dakika sabit). Bu eklenti paneli atlar ve BBB istemcisinin kendisinin kullandığı
`breakoutRoomCreate` GraphQL mutasyonunu moderatörün kendi oturumuyla çağırır.

## Akış

1. Corpitall'da toplantının **Alt odalar** bölümünde odalar, kişiler, **Süre (dakika)** ve beş
   seçenek kaydedilir (`meeting_breakout_plans` koleksiyonu).
2. Nuxt, BBB `create` çağrısına `pluginManifests=[{"url": BBB_BREAKOUT_PLUGIN_MANIFEST_URL}]` ekler.
3. Moderatör katılırken Nuxt join'e iki değer ekler:
   - `userdata-breakout_plan_token`: kısa ömürlü, HMAC imzalı anahtar (meetingID + userID + bitiş)
   - `userdata-breakout_plan_url`: plan adresi (`https://api.corpitall.com/bbb-plugin/breakout-plan`)
   BBB bu değerleri yalnız o kullanıcının kendi oturumuna gösterir (`user_metadata`).
4. Toplantıda moderatör **+** menüsünde **Planlı odaları başlat**'a basar. Eklenti planı
   `POST {url}` ile okur (gövde: `{"token": "..."}`), kişileri BBB kullanıcılarıyla eşleştirir
   ve onay penceresi gösterir.
5. **Odaları başlat** → `breakoutRoomCreate` (süre, `freeJoin`, `captureSlides`, `captureNotes`,
   `sendInviteToModerators`, `inheritLockSettings`, `record`, odalar ve kullanıcıları).

### Alt oda kaydı ("Alt odalar kayıt alınsın")

BBB 3.0'da alt oda kaydı = `breakoutRoomCreate.record` **ve** ana toplantının `breakoutRoomsRecord`
create parametresi. Alt odalar `autoStartRecording` / `allowStartStopRecording` değerlerini ana
toplantıdan alır. Eklenti her zaman `record=true` gönderir; Corpitall (`functions/bigbluebutton.ts`)
planı olan toplantıda `breakoutRoomsRecord=true` ekler ve:

- **İşaretli:** `autoStartRecording=true` → alt odalar kendiliğinden kaydeder.
- **İşaretsiz:** `autoStartRecording=false`, `allowStartStopRecording=true` → alt odalarda moderatör için
  "Kayıt al" düğmesi. Ana oda önceden otomatik kaydediliyorsa `meta_corpitall-main-autorecord=true`;
  join'de moderatöre `userdata-breakout_main_autorecord=true` verilir ve eklenti ana oda kaydını bir kez başlatır
  (`src/lib/recording.ts`).

Create parametreleri yalnız toplantı ilk oluşturulurken geçerlidir.

### Kişi eşleştirme

- Önce BBB `extId` (Corpitall'ın join'de gönderdiği `userID`) ile. Speed networking'de katılımcı
  kimliğinin yanında kullanıcının kendi kimliği de denenir.
- Eşleşmeyen kişi için, henüz atanmamış ve **adı birebir aynı tek** bir katılımcı varsa ad ile
  (Türkçe harf ve büyük/küçük harf farkı yok sayılır). Aynı adda iki kişi varsa tahmin yapılmaz.
- Toplantıda olmayanlar pencerede "Toplantıda değil" diye listelenir. Plana girmeyenler ana odada kalır.

### Sürüm uyumu

`inheritLockSettings` 3.0.x'e 2026 ortasında eklendi; oda başına `allPages`/`presId` resmi istemcinin
gönderdiği alanlar. Sunucu bir şekli reddederse eklenti sırayla daha eski şekilleri dener
(bkz. `src/lib/payload.ts`, `PAYLOAD_ATTEMPTS`).

## Geliştirme

```bash
npm install
npm test           # saf mantık testleri (Node 22.6+ / 24)
npm run typecheck
npm run build      # dist/BbbBreakoutPlugin.js + dist/manifest.json
npm start          # http://localhost:4701/manifest.json (geliştirme)
```

`BREAKOUT_PLAN_URL=https://... npm run build` ile join'de adres gelmediğinde kullanılacak yedek
adres değiştirilebilir (varsayılan `https://api.corpitall.com/bbb-plugin/breakout-plan`).

## Yayınlama (hosting)

`dist/` içindeki iki dosya herhangi bir HTTPS sunucusundan verilebilir. Önerilen yol BBB sunucusu:

```bash
# BBB sunucusunda
sudo mkdir -p /var/www/bigbluebutton-default/assets/plugins/bbb-breakout-plugin
sudo cp dist/BbbBreakoutPlugin.js dist/manifest.json /var/www/bigbluebutton-default/assets/plugins/bbb-breakout-plugin/
# manifest adresi: https://meet.corpitall.com/plugins/bbb-breakout-plugin/manifest.json
```

Alternatif: dosyaları `corpitall.com/public/bbb-breakout-plugin/` altına koyup
`https://corpitall.com/bbb-breakout-plugin/manifest.json` kullanmak. `javascriptEntrypointUrl`
manifest'e göre görelidir. Sürüm değiştikçe `manifest.json` içindeki `version`'ı artırın (önbellek).

## Ortam değişkenleri

| Nerede | Değişken | Açıklama |
|---|---|---|
| corpitall.com (Nuxt) | `BBB_BREAKOUT_PLUGIN_MANIFEST_URL` | Manifest'in https adresi. Boşsa eklenti kapalı (ne manifest ne anahtar eklenir). |
| corpitall.com (Nuxt) | `BBB_PLUGIN_TOKEN_SECRET` | İsteğe bağlı. Boşsa `BBB_SECRET`. |
| corpitall.com (Nuxt) | `BBB_PLUGIN_TOKEN_TTL` | Saniye, varsayılan 21600 (6 saat), en fazla 86400. |
| corpitall.com (Nuxt) | `BBB_BREAKOUT_PLAN_URL` | İsteğe bağlı. Boşsa `NUXT_PUBLIC_ASSET_BASE` + `/bbb-plugin/breakout-plan`. |
| corpitall-api | `BBB_PLUGIN_TOKEN_SECRET` | Nuxt ile aynı değer olmalı. Boşsa `BBB_SECRET`. |

## Güvenlik

- Plan ucu tarayıcı oturumu kabul etmez; yalnız imzalı anahtarı kabul eder. Anahtar tek bir BBB
  meetingID'ye bağlı ve süreli. Yalnız `role=moderator` join'lerine üretilir; istemcinin gönderdiği
  `userdata-breakout_plan_*` değerleri her zaman silinir.
- IP başına 60/dk, anahtar başına 30/dk istek sınırı. Yanıt `Cache-Control: private, no-store`.
- CORS: `https://*.corpitall.com` (meet.corpitall.com dahil) mevcut `CorsMiddleware` ile.

## Sınırlar

- BBB varsayılanı en fazla 16 alt oda (`public.app.breakouts.breakoutRoomLimit`). Corpitall 20'ye
  izin veriyor; fazlası BBB tarafından sessizce reddedilir, eklenti uyarı gösterir.
- Kayıt (`record`) her zaman `true` gönderilir (başlatma şekli ana toplantının `autoStartRecording` değerinden gelir).
- Odalar zaten açıksa başlatma kapalıdır.

## Alt oda istatistikleri (BBB sunucu betiği)

Stok BBB alt odalara toplantı meta verisi aktarmaz ve alt odalarda Learning Dashboard'u kapatır. Bu yüzden
`meta_analytics-callback-url` alt odaların events.xml dosyasına girmez ve istatistik gönderilmez.
`server/post_events_breakout_analytics.rb` bu boşluğu doldurur: kaydedilen her alt oda işlendiğinde ana toplantının
callback adresini bulur (Redis `meeting:info:<ana>`, yoksa ana toplantının events.xml dosyası) ve alt odanın
BBBEvents verisini `<callback>/breakout/<alt oda iç kimliği>` adresine (JWT HS512, securitySalt) gönderir.
Corpitall API `POST meeting-analytics/{toplantı}/breakout/{alt oda}` bunu ana toplantıya bağlı ayrı bir kayıt olarak saklar;
istatistik ve transkript sayfası (`/recording-stats/<alt oda iç kimliği>`) ana toplantının yetkileriyle açılır.

Kurulum (BBB sunucusunda):

```bash
sudo install -m 755 server/post_events_breakout_analytics.rb /usr/local/bigbluebutton/core/scripts/post_events/
# log: /var/log/bigbluebutton/post_events_breakout_analytics.log
```

Yalnızca kaydı açık alt odalar işlenir (kayıt kutusu seçili, ya da odada "Kayıt al"a basılmış olmalı).
CorpAI özeti alt odalar için çalışmaz: CorpAI 24 haneli Corpitall toplantı kimliği bekler.
