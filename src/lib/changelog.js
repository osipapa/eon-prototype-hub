/* The hub's own changelog, shown from "What's new" in the sidebar.
   Convention: every push that changes the platform adds an entry here
   (newest first) in the same commit. Grouping is by day. Extend the day's
   entry if one already exists for today.

   Each entry's changes are grouped so a long release stays scannable. Use the
   labels in GROUP_ORDER and keep them in that order; drop any group with
   nothing in it.

   An entry may carry `image` (a path under public/, so it survives the Pages
   build) and `imageAlt`. Add one whenever the release is something you can see:
   a screenshot of the change says more than the bullet describing it. Leave it
   off when the work has nothing to show.

   Keep it short: one line per change, what people can see or do, no
   implementation detail. The caption (imageAlt) is one short sentence. */

export const GROUP_ORDER = ["New", "Design", "Behavior", "Under the hood", "Fixes"];

export const CHANGELOG = [
  {
    date: "2026-12-09",
    title: "Press C to comment, and Claude replies in plain words",
    image: "changelog/2026-12-09-comment-shortcut.png",
    imageAlt: "C opens Comments and starts placing a pin on the prototype.",
    groups: [
      {
        label: "New",
        items: [
          "Press C to comment: it opens Comments and starts placing a pin. Press C or Esc again to cancel.",
        ],
      },
      {
        label: "Behavior",
        items: [
          "Claude's replies under comments are short and friendly again: what changed, or a question. No more swearing.",
        ],
      },
    ],
  },
  {
    date: "2026-12-08",
    title: "Compare before and after, and inspect Figma colors",
    image: "changelog/2026-12-08-comparison-view.png",
    imageAlt: "Inspecting the After side's header: its fill, opacity, and Brand/Bold style.",
    groups: [
      {
        label: "New",
        items: [
          "A Comparison tab next to Prototypes and Media puts two designs under a divider you drag to compare.",
          "Each side is a Figma frame link or an uploaded screenshot. Comparisons are shared with the team.",
          "The sidebar lists every comparison, newest first.",
          "Connect Figma to line frames up at their real size, then Inspect any layer for its colors, styles, and component.",
          "Inspect flags colors that don't use a style or variable.",
        ],
      },
      {
        label: "Design",
        items: [
          "Design tokens in Eon Design pages show as token chips, with the token's color beside color tokens. Click one to copy it.",
          "Every color value in Eon Design tables shows its swatch next to it, including Safari tokens written as color.text, color/…/default, or var(--…).",
          "Inspect names a bound Figma color by its Safari token, such as color.text.subtle.",
          "Color scales show as a swatch grid, light to dark, and role tables as cards with their token, like the Safari design site.",
        ],
      },
      {
        label: "Behavior",
        items: [
          "On desktop, the context panel collapses from the canvas toolbar so the prototype gets the full width.",
        ],
      },
    ],
  },
  {
    date: "2026-12-07",
    title: "Claude fixes comments, and anyone can set up @claude",
    image: "changelog/2026-12-07-claude-tag-setup.png",
    imageAlt: "The @claude tab in Connect Claude.",
    groups: [
      {
        label: "New",
        items: [
          "A Comments tab in Connect Claude shows how to get Claude to fix a prototype's comments.",
          "Anyone can set up @claude now. Send Claude one message, paste two values into the hub, and your tags run on your own Claude plan.",
          "Hub copy talks about Claude, not \"an AI\".",
        ],
      },
    ],
  },
  {
    date: "2026-12-04",
    title: "Full view on a phone crops only what a prototype actually reserves",
    groups: [
      {
        label: "Fixes",
        items: [
          "Full view on a phone no longer crops more off a prototype than it reserves. One that lowered its own safe-area inset on touch lost 47px from the top of every screen and 22px from anything sitting on the bottom edge.",
        ],
      },
    ],
  },
  {
    date: "2026-12-03",
    title: "Comments open the popup they were left in, and Claude can work through them",
    image: "changelog/2026-12-03-claude-comments.png",
    imageAlt: "A comment Claude has finished, with a check mark and its reply, above one it is working on.",
    groups: [
      {
        label: "New",
        items: [
          "Claude can read a prototype's comments through the hub connector, with what each pin points at.",
          "While Claude works on a comment it shows ⏳, then ✅ when it's done. Claude can also reply under it. Resolving stays with you.",
          "Claude replies with its own icon, in one-line roasts from an unhinged, drunk designer who swears a lot.",
          "Admins can tag @claude in a comment to have Claude make the change. Typing @ suggests it. One session works per prototype, and later tags wait their turn.",
          "Anyone can reply under a comment.",
        ],
      },
      {
        label: "Design",
        items: [
          "The hub's colours now come from the new Safari design system: purple accents, neutral greys, and pink main buttons in dark mode. The canvas starts on its default background.",
          "The sidebars share one background, and the canvas sits on it as a rounded panel. Menus, pills and popups cast a shadow.",
          "Corners follow one scale: buttons, fields, cards and menus all share the same radius.",
          "Theme and canvas colour open when you rest on their button.",
        ],
      },
      {
        label: "Behavior",
        items: [
          "Clicking any comment left in a popup, menu or later step opens it again, older comments included.",
          "A pin keeps its place when the prototype around it is edited. If its spot is gone, the comment says so.",
          "With a popup open, pins on the page behind it are hidden.",
          "The State menu and grid hold up to 24 states, up from 16.",
        ],
      },
      {
        label: "Fixes",
        items: [
          "The phone frame fits the canvas whole at 100%, clear of the toolbar and of the state bar however many rows it wraps to. The canvas no longer scrolls there.",
          "Side panels dragged wide can't squeeze the canvas: it keeps at least 480px.",
          "Escape closes one thing at a time: the dialog or menu first, then the drawer under it.",
          "Long dialogs scroll on a phone instead of running off the bottom of the screen.",
          "Connect Claude has its heading back: the title on its own line, the description under it.",
          "The toolbar keeps more of a long prototype title when space is tight.",
          "On touch screens, comment actions, reactions, zoom, and the view switches take a tap from a wider area.",
          "A toast that arrives while a sheet or dialog is open on a phone shows at the top, not over its buttons.",
          "Team members: the role picker shows Member in full on a phone.",
          "Animations: the header fits a phone, with the title on one line and the two switches side by side.",
        ],
      },
    ],
  },
  {
    date: "2026-12-02",
    title: "Sign-in as a blueprint sheet, and pins that reopen where they were left",
    image: "changelog/2026-12-02-sign-in-blueprint.png",
    imageAlt: "The sign-in screen: a black glass card on a black sheet of blueprint lines.",
    groups: [
      {
        label: "Design",
        items: [
          "The sign-in screen is black, like the loading screen, with drafting lines behind the card: axes, a dotted guide circle and square, corner crosses and a measure.",
          "The sign-in card is a black glass tile with a lit rim, and carries the Eon Design tile logo.",
          "On the sign-in screen the focus ring is white, not pink.",
        ],
      },
      {
        label: "Behavior",
        items: [
          "A pin on something you had to tap open (a modal, a sheet, a later step) reopens it: clicking the comment replays those taps and lands on the pin.",
          "Pins hide while what they sit on is hidden: a closed modal, a sheet off screen, or a row scrolled out of its list.",
        ],
      },
    ],
  },
  {
    date: "2026-11-30",
    title: "A crash fix, Linear links that follow a moved ticket, and a faster Claude connector",
    groups: [
      {
        label: "Behavior",
        items: [
          "When Claude gets a prototype's slug wrong, the connector names the ones that exist, and an edit that misses says which lines to re-read. Fewer wasted round trips.",
        ],
      },
      {
        label: "Under the hood",
        items: [
          "Every call through the Claude connector skips a sign-in check that added about a third of a second, and Claude no longer re-downloads a prototype it has just read or saved.",
          "Listing prototypes and revisions through the connector no longer recomputes every checksum each time.",
        ],
      },
      {
        label: "Fixes",
        items: [
          "Opening a prototype's Linear ticket no longer freezes and crashes the tab when the ticket's description has an empty heading or bullet.",
          "A prototype keeps following its Linear issue when the ticket moves to another team, such as Design to Engineering. The status stays live, and the saved link updates itself to the ticket's new key.",
        ],
      },
    ],
  },
  {
    date: "2026-11-20",
    title: "State pills that hold still on hover",
    image: "changelog/2026-11-20-state-pills.png",
    imageAlt: "A long state pill open on hover, unfolded in place over its neighbour while the rest of the bar stays put.",
    groups: [
      {
        label: "Behavior",
        items: [
          "A state pill opens when the pointer rests on it, not while it passes over, so crossing one on the way to the next no longer covers the pill you were aiming for.",
        ],
      },
      {
        label: "Fixes",
        items: [
          "Hovering a long state pill on the canvas no longer makes the pills jump between rows or swap places on their own. It unfolds where it sits, over its neighbours, and the rest of the bar stays put.",
          "Picking an option in an open state pill no longer slides the list under the cursor, and arrow keys keep the chosen option fully in view.",
        ],
      },
    ],
  },
  {
    date: "2026-11-19",
    title: "A blueprint tile for the Eon Design logo",
    image: "changelog/2026-11-19-blueprint-tile.png",
    imageAlt: "The new logo: the outlined Eon mark on a black glass tile with blueprint grid lines, in the sidebar and as the tab icon.",
    groups: [
      {
        label: "Design",
        items: [
          "The sidebar logo is now an app-icon tile: the Eon mark as a white outline on black glass, over a blueprint grid and guide circle.",
          "The tile is glass: the grid lines bend at the bevelled edge and inside the round lens behind the mark.",
          "The browser tab icon is the same tile, so it shows on any tab colour.",
          "The loading screen now reads Loading Eon Design… under the mark, in regular weight and no longer in capitals.",
          "On the loading screen the mark is drawn on together with its blueprint lines, not faded in afterwards.",
        ],
      },
    ],
  },
  {
    date: "2026-11-18",
    title: "Eon Design, with a metallic loading screen",
    image: "changelog/2026-11-18-loading-screen.png",
    imageAlt: "The loading screen: the finished Eon mark over its construction lines, above the chrome title.",
    groups: [
      {
        label: "Design",
        items: [
          "The hub is now called Eon Design: in the browser tab, the Full view and Mirror tabs, and the login details admins copy.",
          "The loading screen shows EON DESIGN in bold chrome.",
          "While it loads, the Eon mark is drafted above the title like a logo sheet: axes shoot out from the centre, circles are swept round, guides and measures extend, then the mark fades in as a strong outline. It plays once and always finishes (about 2 seconds) before the hub appears, while a light sweeps across the title.",
          "The sidebar switcher shows the Eon mark as an outline. The browser tab icon is the same drawing, dark or light to suit the tab bar.",
          "When loading ends, the loading screen no longer cuts to the page: the mark breaks into dashes, the guides scatter, and the page fades through.",
          "With a prototype open, the others in the sidebar step back to half strength, so you can see at a glance which one you are on. Hover a row to bring it back.",
          "The browser tab icon no longer turns into a cursor.",
          "The hub's colours, corner radii and spacing now come from the Safari design system: Safari greys for surfaces and text, Safari pink for the accent, and Safari red, amber, green and blue for errors and statuses, in light and dark. Hover tints, loading skeletons, dimmed backdrops behind dialogs, and the sign-in and admin pages use Safari too.",
        ],
      },
      {
        label: "Under the hood",
        items: [
          "The hub opens faster: it loads only the prototype you open, not every prototype's HTML up front. The others load when you switch to them.",
          "Open on your phone and Full view load just the one prototype they show.",
          "The page starts downloading while your sign-in is checked, and the code that rarely changes stays cached between releases.",
        ],
      },
    ],
  },
  {
    date: "2026-11-16",
    title: "Suggest copy on the prototype",
    image: "changelog/2026-11-16-suggest-copy.png",
    imageAlt: "Text selected on a prototype, with new copy being suggested for it.",
    groups: [
      {
        label: "New",
        items: [
          "Select text on a prototype and choose Suggest copy to propose new wording. The comment shows the old text and yours, and the text stays highlighted on the canvas.",
          "In pin mode, drag over text to suggest copy for it. Change copy on the pin ring starts from the pinned text.",
          "Download a prototype's HTML from its … menu in the sidebar.",
        ],
      },
      {
        label: "Fixes",
        items: [
          "A comment pin stays with the step it was placed on. In a popup that changes its title from step to step, the pin shows only on its own step.",
          "Pins move or hide as soon as the prototype changes, without waiting for a scroll.",
        ],
      },
    ],
  },
  {
    date: "2026-11-13",
    title: "Full view follows your light or dark mode",
    image: "changelog/2026-11-13-full-view-device-theme.png",
    imageAlt: "The full view tab in light mode, matching a device set to light.",
    groups: [
      {
        label: "Behavior",
        items: [
          "The full view tab uses your device's light or dark mode, and switches with it. A shared link shows each teammate their own mode.",
        ],
      },
    ],
  },
  {
    date: "2026-11-12",
    title: "Full view at your real screen size",
    image: "changelog/2026-11-12-full-view-tab.png",
    imageAlt: "A desktop prototype in its own tab, filling the whole browser window.",
    groups: [
      {
        label: "Behavior",
        items: [
          "Full view on a Desktop or Laptop prototype opens it in a new tab, where it fills your browser window instead of a fixed frame.",
          "The tab keeps the state you were on, and its link can be shared with teammates.",
        ],
      },
    ],
  },
  {
    date: "2026-11-11",
    title: "Claude connector upgrades and full-height phone view",
    image: "changelog/2026-11-11-phone-full-height.png",
    imageAlt: "A prototype on a phone before and after: it now starts right under the status bar.",
    groups: [
      {
        label: "New",
        items: [
          "Claude can make many edits to a prototype in one step, saved as one version.",
          "Claude can check a prototype against the setup guide (states, media, safe areas, animation demos) before handing it back.",
          "Claude can save images to the media library, or move an image stuck inside a prototype there, and use it as a {{token}}.",
          "Claude can read and change a prototype's State options, create prototypes, and open any state, theme, or screen size in the hub to look at it.",
        ],
      },
      {
        label: "Under the hood",
        items: [
          "Every save Claude makes reports the file's SHA-256, so it can confirm the hub matches its build.",
          "The Claude connector now gives apps the Eon logo as its icon, for those that show one.",
        ],
      },
      {
        label: "Fixes",
        items: [
          "On a phone, prototypes fill the screen from the status bar to the browser bar, without empty bands at the top and bottom.",
        ],
      },
    ],
  },
  {
    date: "2026-11-05",
    title: "Videos in the media library",
    image: "changelog/2026-11-05-media-videos.png",
    imageAlt: "The media library with a video tile next to images, marked Video.",
    groups: [
      {
        label: "New",
        items: [
          "Upload MP4, WebM, or MOV videos (up to 50 MB) to the media library, or paste a video link.",
          "Use a video in a prototype with <video src=\"{{name}}\">. Replace it and every prototype updates.",
          "Video tiles play on hover, and the setup prompt tells Claude which tokens are videos.",
        ],
      },
    ],
  },
  {
    date: "2026-10-08",
    title: "Eon Design is now a knowledge base",
    image: "changelog/2026-10-08-knowledge-base.png",
    imageAlt: "The Color page: a page tree on the left, token tables with swatches, and Contents on the right.",
    groups: [
      {
        label: "New",
        items: [
          "Foundations pages for Spacing, Color, Typography, Radius, and Elevation, each with its tokens in a table you can scan.",
          "Edit any page, or add one, right in Eon Design. Edits show for everyone live.",
          "Pages link to each other, and each page lists Related pages and the pages that use it.",
          "Claude, through the hub connector, can now look up these pages and quote the right token for whatever it builds.",
          "Download every page as an OKF bundle (okf.md) for any other agent.",
        ],
      },
      {
        label: "Design",
        items: [
          "Pages read like docs: a collapsible page tree with search, a narrower reading column, and Contents that follows you as you scroll.",
          "Hover any heading to copy a link straight to that section.",
        ],
      },
    ],
  },
  {
    date: "2026-10-06",
    title: "A setup prompt that works for any prototype",
    groups: [
      {
        label: "Behavior",
        items: [
          "Copy setup prompt now reads as a universal guide: it says when to update the open prototype and when to start a new one, that the AI never signs in to the hub, and that sign-in screens inside a prototype are mock UI.",
        ],
      },
      {
        label: "Fixes",
        items: [
          "Open on your phone: scanning the QR now signs your phone in as you, so it goes straight to the prototype instead of stopping at a password form. The code holds a one-time sign-in that refreshes every few minutes; Copy link leaves it out.",
        ],
      },
    ],
  },
  {
    date: "2026-10-01",
    title: "Animations on real screens, code alongside",
    image: "changelog/2026-10-01-animations.png",
    imageAlt: "The Animations page: a demo on a desktop screen, with its code beside it.",
    groups: [
      {
        label: "Design",
        items: [
          "On the Animations page the code sits beside each animation, with line numbers, syntax colours, and a copy button.",
          "Animations play on a real phone or desktop screen, scaled to fit, instead of a stretched box. Switch between them at the top; it starts on the device the prototype was built for.",
          "What's new is simpler to scan: one column, the date above each release, a New tag on what you haven't seen, and older releases behind Show earlier updates.",
        ],
      },
      {
        label: "Fixes",
        items: [
          "Animations that size themselves as they start, like Key forms from dots, now play on the Animations page and in Assets instead of showing an empty box.",
        ],
      },
    ],
  },
  {
    date: "2026-09-30",
    title: "Animation assets, cleaner admin, less noise",
    image: "changelog/2026-09-30-estimation.png",
    imageAlt: "The Estimation page: one working week per point size, filled from Monday.",
    groups: [
      {
        label: "New",
        items: [
          "Assets, at the top of a prototype's sidebar: each animation on its own, to preview and replay. Open one, or all of them, on a hosted Animations page with its timing, both themes, and code to copy. Every animation has its own link to share.",
          "The setup prompt asks prototypes to declare every animation as a standalone demo. Assets lists only those, so rebuild older prototypes to fill it.",
          "Admins see a new password in full when they set it, with Generate and Copy. It stays in the member's row until you leave the page.",
          "Everyone's icon is their Slack photo, with their Slack name: in the sidebar, on comments, on who's viewing, and on the admin page. Anyone without a photo gets a coloured initial.",
        ],
      },
      {
        label: "Design",
        items: [
          "No more all-capitals labels, small text is bigger, and the leftover gradients are gone (icons keep theirs).",
          "The sidebar footer shows your profile and email above the buttons. What's new has a megaphone instead of sparkles.",
          "Admin has one Member column, a Password column, and a menu for walkthroughs and deleting an account.",
          "Estimation shows every point size on one chart: a row per size, each a working week filled from Monday, so the doubling is easy to see.",
          "Sizes past 16 sit under a split line.",
          "Two worked examples: splitting a 32 into cards that each ship, and re-pointing a card with a reason.",
          "Every tab bar looks the same: plain labels, the active one underlined in white (ink in light mode).",
          "Counts are gone from tabs, prototype rows, Media, Prompts, What's new, and Admin. Unread badges stay.",
        ],
      },
      {
        label: "Behavior",
        items: [
          "Resolved comments have their own tab next to Comments and History, instead of a second row of tabs.",
          "Eon Design opens on Handoff flow and hides pages that aren't written yet.",
          "A prototype with no Linear issue says so quietly instead of in red.",
          "Notifications show at the top of the screen, clear of the comment box.",
          "Issue keys on prototype rows have a faint outline in their Linear status colour.",
          "The walkthrough is one short tour for everyone, opened on the SDK prototype: screen sizes, states, opening a prototype on your phone with the QR code, and animations. Each step is a single line, in your light or dark theme. Admins start it for a teammate without picking a track.",
          "Status / Groups sits full width above the prototype list instead of beside Copy setup prompt.",
          "Copy embed link is gone. Embeds didn't play in Notion, Confluence, or Miro, so share the prototype's hub link instead.",
          "Prototype links need sign-in again everywhere, including inside other pages.",
        ],
      },
    ],
  },
  {
    date: "2026-09-29",
    title: "Embeds, archive, and bulk select",
    image: "changelog/2026-09-29-embeds.png",
    imageAlt: "A hub prototype embedded in a doc, with its states and Open in Eon above it.",
    groups: [
      {
        label: "New",
        items: [
          "Paste a prototype link into Notion, Confluence, or Miro as an embed and the live prototype plays right there, like a Figma link.",
          "Embeds open in the device, theme, and state the link had. Anyone can switch states and theme, or open it in the hub.",
          "Copy embed link in a prototype's menu.",
          "Embeds don't need sign-in, so anyone who can see the page sees the prototype.",
          "A prototype linked to a Linear issue shows up in that issue's links, and follows renames and relinks. Linear can't play embeds, so this is how it appears there.",
          "Archive a prototype to keep it without seeing it. Archived ones wait in a folded section at the bottom of the sidebar, and Restore brings them back.",
          "Select several prototypes at once: pick Select in a prototype's menu, or Cmd/Ctrl-click or Shift-click rows. Then move, archive, or delete them together.",
        ],
      },
      {
        label: "Behavior",
        items: [
          "Delete no longer asks first. Archive anything you might want again.",
          "New prototypes need a Linear ticket (its URL or key, like DES-123). HTML comes in by dropping or browsing for a file; the paste box is gone.",
        ],
      },
    ],
  },
  {
    date: "2026-09-25",
    title: "Connect Claude",
    image: "changelog/2026-09-25-connect-claude.png",
    imageAlt: "The Connect Claude guide: four illustrated steps from Settings to your first request.",
    groups: [
      {
        label: "New",
        items: [
          "Connect Claude: use your own Claude app, claude.ai, or Claude Code to read and edit prototypes as you. Open it from the plug in the sidebar footer.",
          "Connect Claude walks you through it step by step, for the Claude app or Claude Code, and says whether sign-in is on yet.",
          "Two people's Claudes can edit one prototype at once. Edits to different parts both land, and everyone sees them live.",
          "History says when a change came through Claude.",
        ],
      },
      {
        label: "Behavior",
        items: [
          "A linked local file pauses publishing if someone else saved since your last sync. Pull their version into your file, or overwrite with yours.",
        ],
      },
      {
        label: "Under the hood",
        items: [
          "Every prototype keeps its last 30 saved revisions, and Claude can restore any of them.",
        ],
      },
    ],
  },
  {
    date: "2026-09-24",
    title: "Split view and status sections",
    image: "changelog/2026-09-24-split-view.png",
    imageAlt: "Two prototypes side by side, with the sidebar grouped by Linear status.",
    groups: [
      {
        label: "New",
        items: [
          "Split view: drag a prototype onto the canvas to open it beside the one you're on. Its menu has Open in split view too.",
          "Click a pane to make it active. Comments, pins, and shortcuts follow it; device, theme, and zoom apply to both.",
          "Collapse the sidebar from its header or with [. Hover the left edge to bring it back over the canvas.",
        ],
      },
      {
        label: "Behavior",
        items: [
          "Prototypes are grouped by their Linear status. Switch to Groups for your own groups.",
          "Anyone on the team can rename, reorder, regroup, and delete any prototype from its menu.",
          "Double-click a prototype to rename it, drag it to reorder, or use the pencil to rename a group.",
          "Checks and Figma links are gone from the context panel.",
        ],
      },
    ],
  },
  {
    date: "2026-09-23",
    title: "Your phone, automatic checks, and shortcuts",
    image: "changelog/2026-09-23-phone-and-checks.png",
    imageAlt: "The phone QR popover showing Phone connected, next to the Checks results.",
    groups: [
      {
        label: "New",
        items: [
          "Open on your phone: scan the QR next to Full view. Taps, typing, and scrolling mirror both ways.",
          "Checks test every state at phone width for overflow, tap targets, contrast, and small fields.",
          "⌘K jumps to any prototype, most recent first.",
          "Shortcuts: ← → states, 1 to 4 device, G grid, T theme, F full view.",
          "Copy screenshot, next to zoom, puts the current state on your clipboard.",
          "Edit or delete your own comments. A comment's time links straight to it.",
        ],
      },
      {
        label: "Behavior",
        items: [
          "Prototypes reopen in the device you last used for them.",
          "The address bar keeps the device, theme, and state, so a copied link opens the same view.",
          "Linear tickets show as chips in their status color.",
          "Signing in takes you to the link you opened.",
        ],
      },
      {
        label: "Fixes",
        items: [
          "Full view on phones stays in the hub. Double-tap empty space or go back to leave.",
          "The walkthrough can be finished again.",
          "Dialogs keep your typing when the page updates.",
          "On phones, fields don't zoom, comment actions show, and Return adds a line.",
          "The Controls sheet on phones shows pills and grids, not circles.",
          "The laptop toolbar fits on one line with both panels open.",
          "On this page links in Eon Design scroll to their section.",
          "Pick a group in New prototype is a dropdown with every group.",
        ],
      },
    ],
  },
  {
    date: "2026-09-22",
    title: "Upload images, a calmer Media page, and maps",
    image: "changelog/2026-09-22-media.png",
    imageAlt: "The Media page with your library first and Upload image at the top.",
    groups: [
      {
        label: "New",
        items: [
          "Upload images to Media, or drop them anywhere on the page. They work as {{tokens}}.",
          "Replace an image by dropping a file on it, or from its menu.",
          "Prototypes can use real Mapbox maps; the setup prompt carries the token and style.",
          "Move a prototype to another group, or a new one, from its menu.",
        ],
      },
      {
        label: "Design",
        items: [
          "Media shows your library first, each image's token one click from your clipboard.",
        ],
      },
    ],
  },
  {
    date: "2026-09-04",
    title: "Tracking moves into Eon Design",
    image: "changelog/2026-09-04-tracking.png",
    imageAlt: "Eon Design open on the Websites tracking page.",
    groups: [
      {
        label: "New",
        items: [
          "Websites explains how eonrides.com tracks a click and opens the right app screen.",
          "Mixpanel documents the trip review events, with every property and payload.",
        ],
      },
      {
        label: "Behavior",
        items: [
          "Pages still being written are marked In progress.",
          "Old /tracking links open the Mixpanel page.",
        ],
      },
    ],
  },
  {
    date: "2026-08-28",
    title: "Light mode gets its contrast back",
    image: "changelog/2026-08-28-contrast.png",
    imageAlt: "The state control in light and dark, with the selected pill clearly visible.",
    groups: [
      {
        label: "Design",
        items: [
          "The selected state pill is visible in both themes.",
          "Light mode has real elevation, and secondary text passes AA everywhere.",
        ],
      },
      {
        label: "Behavior",
        items: [
          "The canvas follows the prototype theme: white for light, black for dark.",
        ],
      },
    ],
  },
  {
    date: "2026-08-27",
    title: "The workspace gets a hierarchy",
    groups: [
      {
        label: "New",
        items: [
          "Full view stays in the app; panels slide in from the screen edges.",
          "Pinch to zoom the canvas on a trackpad.",
          "Long state lists collapse around the current state and expand on hover.",
          "The mobile viewport renders inside an iPhone 17 Pro frame.",
          "Reconnect a previously linked local file from the Source row.",
          "Eon Design has Linear pages: handoff flow, estimation, and card quality.",
        ],
      },
      {
        label: "Design",
        items: [
          "Three regions: prototypes on the left, the canvas in the middle, context on the right.",
          "One toolbar row instead of two, and zoom, theme, and background in one corner.",
          "Dark mode has a proper elevation ladder.",
        ],
      },
      {
        label: "Behavior",
        items: [
          "Paste a Figma link without turning on compare first.",
        ],
      },
      {
        label: "Fixes",
        items: [
          "Side panels no longer overlap after shrinking the window.",
        ],
      },
    ],
  },
  {
    date: "2026-08-20",
    title: "Eon Design grows beyond tabs",
    groups: [
      {
        label: "New",
        items: [
          "The Eon logo opens a switcher between the areas of the hub.",
          "A new Eon Design home for principles, process, reviews, and handoff.",
        ],
      },
      {
        label: "Design",
        items: [
          "What's new became a timeline of releases.",
        ],
      },
      {
        label: "Behavior",
        items: [
          "Prompts use the same menu and delete confirmation as prototypes.",
          "Custom media can be deleted; resetting restores the default.",
        ],
      },
      {
        label: "Fixes",
        items: [
          "Logos no longer flash a placeholder while loading.",
        ],
      },
    ],
  },
  {
    date: "2026-08-10",
    title: "Prompt library organization",
    groups: [
      {
        label: "Behavior",
        items: [
          "Delete categories and prompts from the sidebar.",
          "Deleting a category moves its prompts to another one.",
          "Empty categories stay visible.",
        ],
      },
    ],
  },
  {
    date: "2026-07-28",
    title: "The Prototype Hub is now the Design Hub",
    groups: [
      {
        label: "New",
        items: [
          "A shared prompt library the team can create, fill, and copy from.",
          "A Mixpanel setup guide with a prompt, event contract, and QA checklist.",
        ],
      },
      {
        label: "Design",
        items: [
          "Prototypes, Prompts, and Tracking share one theme and navigation.",
        ],
      },
    ],
  },
  {
    date: "2026-07-21",
    title: "Comments jump to their pin",
    groups: [
      {
        label: "New",
        items: [
          "Click a pinned comment to restore its device, theme, and state, and scroll to the spot.",
        ],
      },
      {
        label: "Behavior",
        items: [
          "Pins keep their place in long and multi-screen prototypes.",
        ],
      },
      {
        label: "Fixes",
        items: [
          "Uploaded prototypes no longer disappear after editing a link.",
        ],
      },
    ],
  },
  {
    date: "2026-07-20",
    title: "Pinned feedback, reactions, and quicker commenting",
    groups: [
      {
        label: "New",
        items: [
          "Pin comments to elements; a line connects each comment to its pin.",
          "A quick-comment ring offers common feedback when you drop a pin.",
          "Emoji reactions, and images in comments by paste, drop, or upload.",
        ],
      },
      {
        label: "Behavior",
        items: [
          "Resolve comments and filter Open or Resolved.",
        ],
      },
    ],
  },
];

// Entries may still carry a flat `items` list; read them through this.
export function changelogGroups(entry) {
  if (entry.groups?.length) return entry.groups.filter((group) => group.items?.length);
  return entry.items?.length ? [{ label: null, items: entry.items }] : [];
}

export const CHANGELOG_SEEN_KEY = "eon-changelog-seen";

export function latestChangelogDate() {
  return CHANGELOG[0]?.date || "";
}

export function readSeenChangelogDate() {
  try {
    return window.localStorage.getItem(CHANGELOG_SEEN_KEY) || "";
  } catch {
    return "";
  }
}

export function markChangelogSeen() {
  try {
    window.localStorage.setItem(CHANGELOG_SEEN_KEY, latestChangelogDate());
    window.dispatchEvent(new Event("eon-changelog-seen"));
  } catch {
    // Private mode: the dot just shows again next session.
  }
}
