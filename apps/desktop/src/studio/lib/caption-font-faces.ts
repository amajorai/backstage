// Declares the caption typefaces (`caption-fonts.ts`) to the webview. Only
// the @font-face rules load here; each file is read from the app bundle the
// first time a caption uses it. Imported by the editor's UI modules only, so
// unit tests never load CSS.

import "@fontsource-variable/inter";
import "@fontsource-variable/montserrat";
import "@fontsource-variable/nunito";
import "@fontsource-variable/playfair-display";
import "@fontsource/anton";
import "@fontsource/bebas-neue";
