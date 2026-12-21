import type { ReactNode } from "react";

export type InfoKind = "privacy" | "terms" | "about";

export const INFO_PAGES: Record<InfoKind, { title: string; body: ReactNode }> = {
  privacy: {
    title: "Privacy Policy",
    body: (
      <>
        <p>
          <strong>Your files are never uploaded to a server.</strong> All
          operations — converting documents, images, audio, video and
          archives — run locally in your browser. We never receive, store or
          transmit the contents of your files.
        </p>
        <p>
          Only service settings are stored on your device: your chosen theme
          and conversion options (in the browser's localStorage). This data
          is never sent to us and can be erased by clearing the site data in
          your browser.
        </p>
        <p>
          This site may display Google AdSense advertisements. Google and its
          partners may use cookies and advertising identifiers to show ads
          based on your visits to this and other websites, and to measure ad
          performance. You can turn off ad personalization in the advertiser
          settings:{" "}
          <a href="https://myadcenter.google.com" target="_blank" rel="noreferrer">
            myadcenter.google.com
          </a>{" "}
          and learn more on the page{" "}
          <a
            href="https://policies.google.com/technologies/ads"
            target="_blank"
            rel="noreferrer"
          >
            “How Google uses data”
          </a>
          .
        </p>
        <p>
          If you add your own analytics or other services to the site,
          describe them here. Privacy questions can be sent to the site owner
          using the contact details in the “About” section.
        </p>
      </>
    ),
  },
  terms: {
    title: "Terms of Use",
    body: (
      <>
        <p>
          The service is provided “as is”, free of charge and without any
          guarantee of uninterrupted operation. Conversion runs in your
          browser, so the result depends on the source file format and your
          device's capabilities.
        </p>
        <p>
          You are responsible for the files you process and for having the
          rights to them. Do not use the service for material that is
          prohibited by law.
        </p>
        <p>
          Some formats have technical limits: browsers don't open HEIC on
          every system, and very large files may run out of tab memory. In
          such cases the service reports an error and suggests an
          alternative.
        </p>
      </>
    ),
  },
  about: {
    title: "About",
    body: (
      <>
        <p>
          Forma is a free file converter that runs entirely on your device:
          images to PDF, Word to PDF, PDF to Word and images, tables, music
          and video to GIF, HTML and Markdown, archives, merging and
          splitting PDFs, QR codes and more — with no server uploads, no
          watermarks and no mandatory registration.
        </p>
        <p>
          Put the site owner's real contact details here (email or a feedback
          form) — this also helps with moderation by the Google AdSense
          advertising network.
        </p>
      </>
    ),
  },
};

export const FAQ_ITEMS: [string, ReactNode][] = [
  [
    "Are my files uploaded to a server?",
    "No. All processing happens locally in your browser, on your device. You only need the internet to load the page itself.",
  ],
  [
    "Are my files kept after I close the tab?",
    "No, the file list exists only in the open tab. Your browser keeps just the theme and your last conversion settings.",
  ],
  [
    "Why did the PDF from photos turn out large or small?",
    "Original JPG/PNG files are embedded without recompression, so the size is close to the sum of the source files. If you need it smaller, lower the quality or cap the image side, e.g. 1920 px.",
  ],
  [
    "My iPhone photo (HEIC) won't open. What should I do?",
    "Chrome on Windows and Android can't decode HEIC. Open the photo in the Photos app on your iPhone and save a copy as JPG, or take a screenshot instead.",
  ],
  [
    "Which audio formats are supported?",
    "Input: MP3, WAV, OGG, M4A, FLAC and AAC (whatever your browser can open). Output: MP3 at 128–320 kbps or lossless WAV. You can trim by seconds, adjust volume and speed, convert to mono, and see the track duration.",
  ],
  [
    "How do I make a GIF from a video, and why is it so large?",
    "The video-to-GIF tool takes the selected number of seconds from the start of the clip; the default width is 480 px. The longer the GIF and the higher the frame rate, the bigger the file — for social media, 3–5 seconds at 12 fps is usually enough. The same tool can also extract a single frame as an image.",
  ],
  [
    "PDF to Word came out empty. Why?",
    "This tool builds a DOCX from the PDF's text layer. If the PDF is a scan or made of images, there is no text inside — use “PDF to Images” for such files, and OCR services to recognize scans.",
  ],
  [
    "HTML to PDF lost images from external sites.",
    "For privacy and security, external resources are not loaded during rendering — only images embedded in the page (data:) and local text with styles make it into the PDF. For files with linked images, open them in a browser and print to PDF (Ctrl+P).",
  ],
  [
    "Can I convert sheet music to .mscz or .musicxml?",
    "Yes. The notation tool accepts .mscz, .mscx, .mxl, .musicxml and .xml files and can save the result in any of these formats. Conversions inside a pair (.mscz↔.mscx, .mxl↔.musicxml) are lossless; MuseScore↔MusicXML conversion keeps notes, rhythms (including dots and simple tuplets), voices, staves, clefs, key and time signatures, but ties, beams and articulations may be simplified. It also recognizes sheet music from PDF pages and PNG/JPG images into .musicxml/.mscz — basically: clear black-on-white pages work best, the top staff is read as treble clef (the one below as bass), and key signatures and accidentals are not read.",
  ],
  [
    "How do I turn off personalized advertising?",
    "The Privacy Policy links to Google's advertiser settings, where you can disable personalization or block cookies from advertising partners.",
  ],
];
