import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { deferredDialog } from "@/components/shared/deferred-dialog";

interface NoteProps {
  note: string;
  onOpenChange: (open: boolean) => void;
  open: boolean;
}

const Note = ({ note, open }: NoteProps) => <p>{open ? note : "closed"}</p>;
const ignore = () => undefined;

describe("deferredDialog", () => {
  test("shows nothing and loads nothing while the app starts", () => {
    let loads = 0;
    const Deferred = deferredDialog(() => {
      loads += 1;
      return Promise.resolve(Note);
    });
    expect(
      renderToStaticMarkup(
        <Deferred note="hello" onOpenChange={ignore} open={false} />
      )
    ).toBe("");
    expect(loads).toBe(0);
  });
});
