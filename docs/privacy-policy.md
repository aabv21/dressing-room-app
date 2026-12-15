# Dressing Room privacy policy

[Español](privacy-policy.es.md)

Last updated: December 14, 2026

Dressing Room is a digital closet app: you photograph your clothes, and it suggests outfits, rates
the outfits you build and keeps track of what you wear. This page explains what the app collects,
where it is kept, who processes it and how you can export or delete it. Questions go to
[hello.aabv21@gmail.com](mailto:hello.aabv21@gmail.com).

## What the app collects

- **Your account.** Your email address and a password, which Supabase Auth stores only as a hash.
  If you sign in with Apple or Google instead, the app receives the identity token that service
  issues for you (with your email address, or Apple's private relay address if you chose to hide
  it). For Sign in with Apple, the server also keeps a refresh token, used only to revoke the app's
  access when you delete your account. On Android, Sign in with Apple opens Apple's page in a browser
  tab: you sign in there, with Apple, and the app never sees your Apple password. Instead of an identity
  token, the app then briefly receives Apple's access and refresh tokens, kept in its stored session until
  that session next refreshes, and sends the refresh token to the server, which keeps it as above.
- **Your profile.** The clothing you wear (feminine, masculine or a bit of everything), and,
  only if you give them: your body type, height, chest, waist and hip measurements, clothing and
  shoe sizes, age group, the styles and occasions you like, your city, your language and your color
  palette's season (below). Your weight is never asked for.
- **Your city.** You can type it, or let the app read your location once to find it. The app asks
  for location access only while you use it, and keeps the city's name and its coordinates rounded
  to two decimals (about 1 km), never your exact position. Your phone's own system turns the
  location into a city name.
- **Your time zone.** The name of the zone your phone is set to, such as "America/Bogota", updated when it
  changes. The app uses it only to know which day it is for you when you wash a garment, so the laundry
  count comes out right in any country. It isn't read from your location, and it isn't sent to the AI
  services.
- **Photos of your clothes.** Before a photo leaves your phone, the app removes its background on
  the device (when the phone supports it) and shrinks it to at most 784 pixels, plus a 256-pixel
  thumbnail. Only those two versions are uploaded. The app never saves to or reads from your photo
  library beyond the photos you pick.
- **Outfit photos in your diary.** Only if you add one to a day's entry, with the camera or from your
  gallery: a photo of you wearing that outfit, shrunk on your phone to at most 1280 pixels, plus a
  256-pixel thumbnail. It's stored like your garment photos, in the same private area only your
  account can open, and it's deleted when you remove it, when you delete that entry, or with your
  account. It is never sent to the AI services.
- **"Should I buy it?" photos.** A photo or screenshot of a piece you're thinking of buying is
  prepared the same way on your phone and sent to Anthropic for analysis, then compared with your
  closet. The app doesn't store the photo or the answer, and neither does the app's server, unless you
  save it to your wishlist or tap "Add to my closet", which uploads the photo like any garment photo;
  Anthropic handles the photo under its own retention rules (see "How long it is kept").
- **"Several from one photo".** A mirror or outfit photo may show you as well as your clothes. A copy of
  it, at most 1024 pixels, is sent to Anthropic to find the garments in it and isn't stored, by the app
  or its server: the copies the phone makes while you work are deleted when you're done; only the garments
  you keep are stored, each cropped from the photo like any garment photo. Anthropic handles the photo under
  its own retention rules (see "How long it is kept").
- **Your color palette, only if you take its quiz.** Five questions about your coloring give one of 12
  seasonal palettes, such as "warm autumn". Only that season is stored, in your profile; your answers are
  not. If you start from a selfie, the photo is taken with the front camera, read on your phone to suggest
  answers you then check, and deleted as soon as it's read (if the app is closed before then, the next time
  you open it signed in): it never leaves your phone, isn't stored by the app or its server, and isn't sent to
  any service. When you have a season, it goes to Anthropic as text (such as "warm
  autumn, which favors warm, muted, earthy colors") with your stylist messages, with "For you" requests, and
  when the backup rating runs. You can clear it in Profile → Color palette.
- **Your wishlist, only what you save.** For each checked piece you save: its photo (cut out, like a
  garment's), the attributes the check recognized, the check's result (the verdict, which of your garments
  are similar and how many new outfits it opens, and when it was checked) and, only if you enter them, its
  price, brand and a note. "Check again" compares those attributes with your closet on the app's own
  server; nothing goes to the AI services. An item and its photo are deleted when you remove it, or when you
  tap "I bought it", which turns it into a garment.
- **Resale listings.** When you tap "Write the listing" in "Sell it", the piece's category, colors, pattern,
  material, fit, seasons and formality, and the app's language, are sent to Anthropic to write a title and
  two lines. Its photo, brand, size, notes and price are not sent. Neither the app nor its server stores the
  listing; Anthropic handles what it receives under its own retention rules (see "How long it is kept"). What you share, and where you post it, is up to you.
- **Store links and what you share to the app.** When you add a garment from a store link (pasted,
  or shared to the app from another app on Android), the app's server opens that page and its
  product photo to read the product's name, photo, price, brand and color. Neither the page nor the
  link is stored, and nothing from it goes to the AI services at that step. The photo is then
  prepared and stored like any garment photo, and the price, currency, brand and name (in the
  garment's notes) are filled in for you to change. The store sees a request from the app's server,
  which says it is Dressing Room, never from your phone, with no cookie or detail of your account.
  Something you share to the app from another app (a link or an image) is used only to start adding
  that garment, and nothing is added until you tap "Add to closet": a shared image is shown to you
  first, then treated like a photo you picked.
- **"Ask your stylist" messages.** What you type or dictate in the chat, and the replies, are sent
  to Anthropic to answer them, together with a summary of your closet (each piece's category,
  colors, formality, seasons, wear count and status, and your clothing type, liked styles and color
  palette's season; no photos, measurements or other profile details), and, when it's useful to the answer, today's
  weather where you are (temperature, condition, season), never your city or location. The app keeps the conversation only while the
  screen is open, and neither the app nor its server stores the messages or the summary; Anthropic
  handles them under its own retention rules (see "How long it is kept").
- **Your closet.** Each garment's attributes (category, colors, pattern, material, formality,
  seasons, warmth, fit, occasions), its status (available, in the laundry, lent, donated or sold) and when you donated
  or sold it, how
  often you wear it, whether you took it out of suggestions, and, only if you enter them, what you
  paid for it and in which currency (to show its cost per wear), its brand, its size and your own
  notes (used only in the app, to show and search them; never sent to the AI services).
- **What you wear.** The outfits you save or log as worn, with the day, the occasion and the score,
  and the name you give a saved outfit (used only in the app; never sent to the AI services).
- **Your plans and trips.** The outfit you planned for a day, up to 14 days ahead (its pieces and
  occasion); a plan is deleted automatically 30 days after its day. Also the trips you save from "Pack for a trip": the destination city, the dates, the
  occasion and the outfits and packing list shown. A trip you don't save is not stored.
- **What you don't want suggested.** The outfit combinations you marked "Not for me", so they
  aren't suggested again.
- **Your challenges, only if you start one.** Each challenge you pick in Stats: its kind (such as "wear pieces you
  haven't worn in 3 months"), your goal, its start and end days, and when you paused, finished or ended it. Your
  progress isn't stored: the app works it out on your phone from the outfits you logged and your closet. Nothing
  about a challenge is sent to the AI services, and the app sends no reminders about it.
- **Polls you share by link, only if you make one.** "Which one should I wear?" in Saved turns 2 to 4 of
  your saved outfits into a poll: the question you picked from a fixed list, how long it stays open (3 days at
  most), and each outfit as an image made of its clothes' photos as you saved them (at most 600 pixels): cut
  out, or with the background a photo kept, which can show you (a piece added with "Several from one photo"
  keeps its background unless you turned on "Remove background"); never a selfie or a diary photo. You see
  every card before you share the poll. The server stores the poll, the images, when you closed it early and each
  outfit's vote count. The link's secret code is kept on your phone, and on the server only in a form that
  can't be turned back into the link (a hash), so the link can be shared again only from the phone that made
  it. **Anyone who has the link**, the friends you send it to and anyone they forward it to, can open the
  poll's page in a browser while it's open and see the question and the outfit images; the vote counts show
  only to someone who has voted, and after the poll ends, only people who voted still see the result. The
  page asks search engines not to list it. Nothing about a poll is sent to the AI services.
- **Your household, only if you start or join one.** Profile → Household lets people who live together share
  clothes. The server keeps the household's name, each member's name as they typed it for the household (never
  your email address), who the owner is, when each member joined, and, for an invite, only a form of its code
  that can't be turned back into it (a hash), when it expires and whether it was used; it also counts your tries
  to join for an hour, to stop guessing. **The other members of your household see** that name, the members'
  names, and every piece you choose to share: its photos and all its details, your notes and price included, and
  who has it when it's borrowed. They can't change or delete your pieces. Pieces you don't share, your outfits,
  diary, plans, trips, wishlist, challenges, polls, notices and AI suggestions stay yours alone, and a piece you
  borrow is never used in your suggestions. When you borrow a piece, its owner and the household see that you
  have it. Nothing about the household is sent to the AI services. Photos of a member's piece reach the app as
  links that work for 10 minutes. **If you leave, or the owner removes you,** the others stop seeing your shared
  pieces, and you theirs: the app stops showing them at once, and a photo link already opened works for up to 10
  minutes more. Your shared pieces go back to private, so joining another household later shares nothing until
  you choose again. Pieces you had borrowed, and yours lent to them, are marked available again, and your invites
  stop working; when the owner removes someone, every unused invite of the household stops working too. If the
  owner leaves, the member who joined earliest becomes the owner; when the last member leaves, the household is
  deleted.
- **Votes in a poll.** People who vote need no account and give no name. The poll's page keeps a random
  code for that poll in the voter's browser, so each browser votes once. To stop one network from voting
  over and over, the app's server turns the voter's network (their IP address, or the block of addresses
  around it) into codes that can't be turned back into the address (hashes with two random keys: one made
  each day, and one made for each poll) and stores those codes with the vote and the option chosen; the IP
  address itself is never stored. Each day's key is deleted the next day, and a poll's key once the poll
  ends (at the next daily cleanup), after which no stored code made with that key can be tied back to an
  address. The poll's owner sees only the counts, never who voted.
- **Your voice, only when you tap a mic.** Dictating a city, Today's occasion or a stylist message uses the
  microphone only while you hold that session (tap to start, tap again or pause to stop); the app
  never records or keeps the audio. Your phone's own speech recognizer turns it into text: on an
  iPhone that supports it, entirely on the phone; otherwise Apple's (iPhone) or the phone's speech
  service, usually Google's (Android), may receive the audio to transcribe it, under their own
  privacy terms. Only the resulting words reach the app, which uses a dictated city or occasion
  exactly like a typed city, a tapped occasion or a typed message. A stylist reply you have read
  aloud is spoken by your phone's own voices.
- **Your calendar, only if you turn it on.** With Profile → "Use my calendar" on, the app reads today's
  events from your phone's calendars, on your phone, to fill in Today's occasion (such as "office" for a
  weekday meeting). It looks only at each event's title, time and whether it was canceled, and only the occasion
  that comes out is used, exactly like an occasion you tap: it goes with your outfit suggestions, a rating and the outfits you
  log. Your events' titles and times and your calendars' names never leave your phone, and the app doesn't
  store them, log them or put them in crash reports. The app asks for calendar access only when you turn
  the switch on, and on Android it asks only to read your calendar, never to change it. An occasion you
  pick yourself always wins for the day; turning the switch off, or calendar access off in your phone's
  settings, stops it.
- **Usage counts.** How many AI requests, store links and polls of each kind you used each day, to enforce the daily
  limits, and the results of recent AI requests, so repeating one costs nothing.
- **Notifications from the app, only if you turn them on.** In Profile → "Notifications from the
  app", "Garments ready to review" and "Weekly summary" are off until you turn one on. Then the app
  stores your phone's push token (the address push services deliver to), which notices you chose,
  your phone type (iPhone or Android), when it last told you garments were ready, and a fingerprint of
  a random code the app makes on your phone, so only your phone can register or remove its token. The
  token is stored only to send the notices you turned on. If another account already holds your
  phone's token (for example after restoring the app's data), the app proves your phone receives it
  with a one-time code sent as a silent notification; for that check the server keeps the token, your
  account id and fingerprints of the code for up to an hour.

- **Crash reports.** When the app runs into an error, it sends a report to the app's own Supabase
  project, and to no crash-reporting service: the error message and where in the app's code it
  happened (a stack trace), the screen you were on, the app's version and update, your phone type
  and its system version, the time, and your account id if you're signed in. The error message may
  quote something you typed, and the screen's address can carry a garment's id. Before a report
  leaves your phone, the app removes email addresses and the credentials it recognizes in web
  addresses, sign-in headers and JSON fields (passwords, tokens and keys). A report that can't be sent right away (offline, or the app closed) waits on your phone, at
  most the 10 newest, and is sent the next time you open the app, only while the same account is
  signed in. The server also counts, per hour, the reports its limits turned away, with no other
  detail.

The app has no ads, no analytics and no tracking, and your data is never sold.

## Where it is kept

Everything above is stored in one [Supabase](https://supabase.com) project: the database, the
sign-in service and a private storage area for the photos. Supabase also sends your sign-up
confirmation and password-reset codes to your email address, through the email service set up for
the project. Each row and each photo belongs to your account, and the database's security rules
let only your signed-in account read or change it, with one exception you choose: a piece you share with your
household, which its members can read (with its photos) but not change. The app talks to Supabase over encrypted
connections and holds no other key.

Your phone also keeps a copy of your closet, the outfits you logged, today's outfit suggestions, your saved outfits, your
planned outfits, the packing items you checked off for each trip, the combinations you marked "Not
for me", your last "For you" ideas, your current challenge and cached photos, so the app works offline. It also keeps the links of
the polls you made on it, so you can share them again. A photo waiting to upload is kept in the app's own
folder until it is uploaded. If you turn on the daily reminder, its time stays on your phone and
the phone itself schedules the notification (on a day you planned, it names the planned pieces):
nothing about it reaches a server or a push service. If you turn on "Use my calendar", that choice
stays on your phone too, and your events are read there each time, never copied into the app. On Android, if
you add the Dressing Room widget to your home screen, it shows your outfit for the day with its photos, where
anyone who sees your phone can see them; the photos it shows are copies in the app's own folder, and signing
out or deleting your account clears the widget and deletes them. Crash
reports that haven't been sent yet wait on your phone too. Someone who votes in a poll keeps that poll's
random code in their own browser, until they clear the site's data.
"Listen" reads the screen's text with your phone's own text-to-speech voices.

## Who processes it

| Processor | What it receives | Why |
|---|---|---|
| Supabase | Everything listed above | Hosting: the database, sign-in, photo storage and the server functions that call the services below |
| Anthropic (Claude) | For each new garment, its prepared photo (cut out and at most 784 pixels) and the clothing type you chose. When the rating service is unavailable, the same anonymous summary that TypeSafe receives, plus your color palette's season as text if you have one. For "For you", only generic descriptions of the suggested pieces, how many of your garments and outfits each one combines with, the app's language (English or Spanish) to write the lines in and your color palette's season as text if you have one, with nothing else about you. For "Should I buy it?", the photo you take or pick (prepared the same way) and your clothing type; the app and its server store them only if you save the piece, and Anthropic handles the photo under its own retention rules. For "Several from one photo", a copy of the photo (at most 1024 pixels), which may show you; the app and its server don't store it, only the garments you keep from it, and Anthropic handles it under its own retention rules. For a resale listing, the piece's category, colors, pattern, material, fit, seasons and formality and the app's language, never its photo, brand, size, notes or price. For "Ask your stylist", your chat messages, the language you use the app in, the closet summary described above (with your color palette's season, if you have one) and, when useful, today's weather where you are (temperature, condition, season); neither the app nor its server stores them, and Anthropic handles them under its own retention rules. | Recognizing each garment's attributes; a backup outfit rating; the short lines on the "For you" cards; recognizing a piece you're thinking of buying; finding the garments in one photo; writing a resale listing; answering your stylist chat |
| TypeSafe (Jev) | An anonymous summary only: your clothing type, body type, a height range (short, medium or tall), age group and styles; the occasion, the weather and the season; and each piece's category, colors, pattern, formality and fit. Never a photo, an exact measurement, a size, your name or your email. | Rating outfits and ranking suggestions |
| Open-Meteo | Your city's coordinates, or the city's name when there are none; for "Pack for a trip", the destination city's name and the app's language, then that place's coordinates | The day's weather; a trip's daily forecast |
| Apple | Your Sign in with Apple identity, and, when you delete your account, a request to revoke the app's access | Sign-in, and ending that link when you leave |
| Google | Your Sign in with Google identity | Sign-in |
| Brevo | Your email address and the confirmation or reset code | Sending your account's emails |
| Cloudflare (Turnstile) | Only while the sign-in check is on, when you create an account, sign in with your password, ask for a new sign-up code or ask for a reset code: your IP address and signals from the phone's web view (browser and device characteristics, and how the check's page is used), and, from the sign-in service, the check's one-time answer with your IP address. Never your email, password or anything in your closet. Signing in with Apple or Google, or staying signed in, never shows the check. Only if the owner also turns on the check for poll votes, when someone votes in a poll: the same kind of signals from the voter's browser, and, from the app's server, the check's one-time answer. Never a name, the poll or the vote | Telling people from automated sign-ups and automated votes |
| GitHub (Pages) | Only while the sign-in check is on: the request for the check's page, with your IP address, as for any website. For a poll, the request for the poll's page from anyone who opens its link, with their IP address; the link's secret code is in the part of the address a browser never sends | Hosting the check's page and the poll page |
| Expo (app updates) | When the app checks for an update of itself: your phone type (iPhone or Android), the app build's version and update channel, which updates it has and which failed, a random installation id the update library creates on your phone, and, after a crash while the app was opening, the first part of that error's message. Nothing about your account, closet or profile | Delivering fixes to the app without a new install |
| Expo (push notifications) | Only if you turn on a notice: your phone's push token and each notice's text ("3 garments are ready to review", or your week's count of logged outfits and pieces waiting to be worn), which Expo hands to Apple's or Google's push service to show on your phone | Delivering the notifications you turned on |

Crash reports go only to Supabase, with everything else above; no crash-reporting or analytics
service receives them, except the message of a crash while the app was opening, which the update
library sends to Expo as described above.

The AI services receive these requests from the app's server, never directly from your phone, and
the app's server never sends them your photos except for the garment recognition and the "Should I
buy it?" check described above.
When you add a garment from a store link, the app's server requests that page and its photo from
the store's own website, sending nothing about you; the store's privacy policy applies to its site.
When you tap "Search in stores" on a "For you" idea and pick a store (Falabella, Mercado Libre,
Google Shopping or Google, depending on your country), your browser opens that store's search for
generic words such as "camel blazer women"; the store's own privacy policy applies to that search.
When you pick a resale site in "Sell it" (GoTrendier, Mercado Libre or Vinted, depending on your country), your
browser opens that site's page with nothing about you or the piece; its own privacy policy applies there.

## How long it is kept

Your data stays until you delete it or delete your account, except plans, which go 30 days after
their day, your household membership (until you leave, are removed, or delete your account; a household goes
with its last member, and its invites when used, expired or replaced; your join tries after an hour), polls (each lasts at most 3 days; about 7 days after it ends, a daily cleanup deletes its votes,
its images and the poll itself; each day's key for the voters' codes is deleted the next day, and each poll's
key once the poll ends), crash reports and the hourly counts of turned-away reports, which are deleted
automatically after 30 days (and a report goes with your account), and your phone's push token, which is deleted when you turn both notices off, when you
sign out on that phone, when Apple or Google report the phone no longer accepts it, or with your
account. You can delete any garment (its photos
are removed too), any logged wear (with its outfit photo), saved outfit, plan, saved trip, wishlist item (with its photo) or poll (with its images and votes; you can also close one early) at any time, put a piece back into
suggestions from its detail screen, and restore every hidden combination from Profile. The owner keeps a nightly backup of the database
and photos on their own computer, for recovery only, and keeps the 14 most recent ones; data you
delete disappears from the backups after the next 14 nightly backups (about two weeks when they run
every night).

Each processor above applies its own retention rules to what it receives from the app.

## Your choices: export and deletion

- **Export.** Profile → Privacy → "Export my data" gives you a ZIP file with your profile (your time zone,
  body measurements and color palette's season included), garments (with any prices, brands, sizes and notes you entered), outfits, wears, planned
  outfits, saved trips, wishlist, challenges, polls (each one's question, dates and vote counts, not its link or
  images), the combinations you marked "Not for me", your notification choices (not the push
  token itself) and your household's id (not its members, their names, their pieces, or who has a piece you lent), plus your garment, outfit and wishlist photos as image files. The phone builds the file and hands it to
  the share sheet; the app keeps only the newest one, in its cache, and deletes it with your account. If a photo can't
  be downloaded, you get the data alone, with links to your photos that work for one hour. Keep the file somewhere
  private. Crash reports aren't in it: they're kept only to fix errors and go after 30 days, though a message may quote
  something you typed and the screen's address can carry a garment's id; to ask for yours, write to the address below.
- **Import.** Profile → Privacy → "Import a closet" adds the garments, outfits, wears, plans, saved trips, wishlist,
  combinations and photos from such a file to the account you're signed in to, as your own new rows, each piece
  private. Your profile, notification choices and household aren't changed. The file is read on your phone; only what it adds is sent, to the same server as
  anything else you save, and no part of it goes to an AI provider. The app deletes its copy of the file when the
  import ends or fails; on an iPhone the system also keeps a temporary copy, which iOS clears by itself.
- **Delete your account.** Profile → Privacy → "Delete account", confirmed twice, removes your
  photos and poll images, revokes Sign in with Apple if you used it, takes you out of your household (as leaving
  does, above: your shared pieces disappear from the others' view, pieces lent between you and them are marked available,
  and the member who joined earliest becomes the owner, or the household is deleted if you were its only member),
  and deletes your account and every row that belongs to it, your polls and their votes included. The app then clears its copy of your data on that phone and signs you out.

You can also change or clear any profile field at any time in the Profile tab, and choose not to
give your city or body details at all.

## Changes and contact

If this policy changes, the new version will be posted on this page with a new date. For any
question, or to ask for your data or its deletion, write to [hello.aabv21@gmail.com](mailto:hello.aabv21@gmail.com).
