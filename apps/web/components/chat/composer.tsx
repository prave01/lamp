"use client";

import * as React from "react";
import { ArrowUp, Square } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

/*
 * The field and the send key share one bordered container so the focus ring
 * wraps both. The textarea grows with its content (field-sizing) up to 12rem.
 * Enter sends, Shift+Enter adds a line. While a response is generating, the
 * send key becomes a stop key in the same spot.
 */
export function Composer({
  onSend,
  disabled = false,
  generating = false,
  onStop,
  placeholder = "Message the agent",
}: {
  onSend: (text: string) => void;
  disabled?: boolean;
  generating?: boolean;
  onStop?: () => void;
  placeholder?: string;
}) {
  const [value, setValue] = React.useState("");
  const canSend = !disabled && !generating && value.trim().length > 0;

  function submit() {
    if (!canSend) return;
    onSend(value);
    setValue("");
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      className="flex items-end gap-2 rounded-xl border bg-card p-2 shadow-xs transition-[border-color,box-shadow] focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50"
    >
      <Textarea
        name="message"
        aria-label="Message"
        placeholder={placeholder}
        rows={1}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            submit();
          }
        }}
        className="max-h-48 min-h-9 flex-1 resize-none border-0 bg-transparent px-2 py-1.5 shadow-none focus-visible:ring-0 dark:bg-transparent"
      />
      {generating ? (
        <Button
          type="button"
          size="icon"
          variant="secondary"
          className="size-9 shrink-0"
          aria-label="Stop generating"
          onClick={onStop}
        >
          <Square className="size-3.5 fill-current" />
        </Button>
      ) : (
        <Button
          type="submit"
          size="icon"
          className="size-9 shrink-0"
          aria-label="Send message"
          disabled={!canSend}
        >
          <ArrowUp />
        </Button>
      )}
    </form>
  );
}
