"use client";

import * as React from "react";
import {
  Bot,
  Check,
  Copy,
  Maximize2,
  ShieldQuestion,
  Square,
  Wrench,
  X,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

/*
 * Two voices. People get an inverse-ink bubble aligned right. The agent gets
 * a bordered panel with an avatar, aligned left. Anything a machine produced
 * (tool args, stdout) goes in <ToolCall>, set in mono.
 */
export function Message({
  role,
  children,
  className,
  copyText,
}: {
  role: "user" | "assistant";
  children: React.ReactNode;
  className?: string;
  /** When set, the assistant message shows a Copy button for this text. */
  copyText?: string;
}) {
  if (role === "user") {
    return (
      <div data-role="user" className={cn("flex justify-end", className)}>
        <div className="max-w-[85%] rounded-xl rounded-br-sm bg-primary px-4 py-2.5 text-sm leading-relaxed text-primary-foreground sm:max-w-[75%]">
          {children}
        </div>
      </div>
    );
  }

  return (
    <div data-role="assistant" className={cn("group flex gap-3", className)}>
      <div
        aria-hidden
        className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-md border bg-card"
      >
        <Bot className="size-4" />
      </div>
      <div className="flex min-w-0 flex-1 flex-col items-start gap-1.5">
        <div className="max-w-full space-y-3 rounded-xl rounded-tl-sm border bg-card px-4 py-3 text-sm leading-relaxed text-card-foreground">
          {children}
        </div>
        {copyText ? (
          <div className="flex items-center gap-0.5 text-muted-foreground transition-opacity md:opacity-0 md:group-focus-within:opacity-100 md:group-hover:opacity-100">
            <Button
              variant="ghost"
              size="icon"
              className="size-7"
              aria-label="Copy message"
              onClick={() => void navigator.clipboard.writeText(copyText)}
            >
              <Copy className="size-3.5" />
            </Button>
          </div>
        ) : null}
      </div>
    </div>
  );
}

/*
 * A tool call the server is holding until a person decides. Sits above the
 * composer, which stays disabled while the run is paused.
 */
export function ApprovalRequest({
  name,
  description,
  args,
  onRespond,
}: {
  name: string;
  description: string;
  args: string;
  onRespond: (approved: boolean) => void;
}) {
  return (
    <div
      role="alertdialog"
      aria-label={`Approve ${name}?`}
      className="overflow-hidden rounded-lg border bg-card"
    >
      <div className="flex items-center gap-2 border-b bg-signal-tool-soft px-3 py-2">
        <ShieldQuestion className="size-4 shrink-0 text-signal-tool" />
        <span className="text-sm font-medium">Approval needed</span>
        <Badge variant="tool" className="ml-auto font-mono">
          <Wrench />
          {name}
        </Badge>
      </div>
      <div className="space-y-2 px-3 py-2 text-sm">
        {description ? (
          <p className="text-muted-foreground">{description}</p>
        ) : null}
        <pre className="overflow-hidden rounded-md border bg-background px-3 py-2 break-words whitespace-pre-wrap">
          {args}
        </pre>
      </div>
      <div className="flex justify-end gap-2 border-t px-3 py-2">
        <Button variant="outline" size="sm" onClick={() => onRespond(false)}>
          <X />
          Reject
        </Button>
        <Button size="sm" onClick={() => onRespond(true)}>
          <Check />
          Approve
        </Button>
      </div>
    </div>
  );
}

// Tracks whether an element's content exceeds its (capped) box, so an expand
// button can be shown only when there's actually more to see. Re-checks on
// resize, since wrapping (and so overflow) depends on the box's width too.
function useOverflow<T extends HTMLElement>(dep: unknown) {
  const ref = React.useRef<T>(null);
  const [overflowing, setOverflowing] = React.useState(false);

  React.useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const check = () => setOverflowing(el.scrollHeight > el.clientHeight + 1);
    check();

    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => ro.disconnect();
  }, [dep]);

  return [ref, overflowing] as const;
}

export function ToolCall({
  name,
  args,
  output,
  logs,
  status = "done",
  onStop,
}: {
  name: string;
  args: string;
  output?: string;
  logs?: string;
  status?: "running" | "done" | "error";
  /** Shown as a "Stop" button next to the status while the call is running. */
  onStop?: () => void;
}) {
  const text = output || logs;

  const [argsRef, argsOverflowing] = useOverflow<HTMLPreElement>(args);
  const [expandedArgs, setExpandedArgs] = React.useState(false);

  const [outputRef, outputOverflowing] = useOverflow<HTMLPreElement>(text);
  const [expandedOutput, setExpandedOutput] = React.useState(false);

  // Follow the tail as logs stream in, unless the reader has scrolled up.
  const stick = React.useRef(true);

  React.useEffect(() => {
    const el = outputRef.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [text, outputRef]);

  return (
    <div className="overflow-hidden rounded-lg border bg-background">
      <div className="flex items-center justify-between gap-2 border-b px-3 py-2">
        <Badge variant="tool" className="font-mono">
          <Wrench />
          {name}
        </Badge>
        <div className="flex items-center gap-2">
          <span className="text-xs text-muted-foreground">
            {status === "error"
              ? "Failed"
              : status === "running"
                ? "Running"
                : "Finished"}
          </span>
          {status === "running" && onStop ? (
            <Button
              variant="outline"
              size="sm"
              className="h-6 gap-1 px-2 text-xs"
              onClick={onStop}
            >
              <Square className="size-3" />
              Stop
            </Button>
          ) : null}
        </div>
      </div>

      <div className="relative">
        <pre
          ref={argsRef}
          className={cn(
            "max-h-64 overflow-x-hidden overflow-y-auto px-3 py-2 break-words whitespace-pre-wrap text-foreground",
            argsOverflowing && "pr-9",
          )}
        >
          {args}
        </pre>
        {argsOverflowing ? (
          <Button
            variant="ghost"
            size="icon"
            className="absolute top-1.5 right-1.5 size-6 text-muted-foreground hover:text-foreground"
            aria-label="Expand input"
            onClick={() => setExpandedArgs(true)}
          >
            <Maximize2 className="size-3.5" />
          </Button>
        ) : null}
      </div>

      {text ? (
        <div className="relative border-t">
          <pre
            ref={outputRef}
            onScroll={(e) => {
              const el = e.currentTarget;
              stick.current =
                el.scrollHeight - el.scrollTop - el.clientHeight < 24;
            }}
            className={cn(
              "max-h-64 overflow-x-hidden overflow-y-auto px-3 py-2 break-words whitespace-pre-wrap text-foreground",
              outputOverflowing && "pr-9",
              status === "error" ? "bg-signal-error-soft" : "bg-signal-sandbox-soft",
            )}
          >
            {text}
          </pre>
          {outputOverflowing ? (
            <Button
              variant="ghost"
              size="icon"
              className="absolute top-1.5 right-1.5 size-6 text-muted-foreground hover:text-foreground"
              aria-label="Expand output"
              onClick={() => setExpandedOutput(true)}
            >
              <Maximize2 className="size-3.5" />
            </Button>
          ) : null}
        </div>
      ) : null}

      <Dialog open={expandedArgs} onOpenChange={setExpandedArgs}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 font-mono text-sm font-normal">
              <Wrench className="size-3.5 shrink-0" />
              {name} input
            </DialogTitle>
          </DialogHeader>
          <pre className="max-h-[70vh] overflow-x-hidden overflow-y-auto rounded-md border bg-background px-3 py-2 break-words whitespace-pre-wrap text-foreground">
            {args}
          </pre>
        </DialogContent>
      </Dialog>

      <Dialog open={expandedOutput} onOpenChange={setExpandedOutput}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 font-mono text-sm font-normal">
              <Wrench className="size-3.5 shrink-0" />
              {name} output
            </DialogTitle>
          </DialogHeader>
          <pre className="max-h-[70vh] overflow-x-hidden overflow-y-auto rounded-md border bg-background px-3 py-2 break-words whitespace-pre-wrap text-foreground">
            {text}
          </pre>
        </DialogContent>
      </Dialog>
    </div>
  );
}
