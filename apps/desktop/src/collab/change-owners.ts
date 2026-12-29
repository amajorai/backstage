// Which guest writes under which Loro peer id. Undo is per user because each
// change carries the id of the document that made it, so a guest that writes
// under someone else's id would put changes in that person's name (and make
// that person's app refuse everything after them). The host checks every
// import against the ids the guests named in their hello.

import { type CollabDocument, ForgedChangesError } from "@/collab/document";

export class ChangeOwners {
  private readonly document: CollabDocument;
  /** Loro peer id by network peer id. The first claim stays. */
  private readonly ids = new Map<string, string>();

  constructor(document: CollabDocument) {
    this.document = document;
  }

  /**
   * Notes the Loro peer id a guest writes under. A guest has one for as long
   * as its connection id lives, and an id has one owner, also after that
   * guest left.
   */
  claim(peerId: string, docPeerId: string | undefined): void {
    if (docPeerId === undefined || this.ids.has(peerId)) {
      return;
    }
    if (![...this.ids.values()].includes(docPeerId)) {
      this.ids.set(peerId, docPeerId);
    }
  }

  /** Throws when `from` sends changes in another guest's name. */
  check(from: string, bytes: Uint8Array): void {
    for (const [peerId, docPeerId] of this.ids) {
      if (peerId !== from && this.document.hasNewChangesOf(docPeerId, bytes)) {
        throw new ForgedChangesError();
      }
    }
  }

  clear(): void {
    this.ids.clear();
  }
}
