"use client";

import * as React from "react";
import { Collapsible } from "radix-ui";
import { Box, ChevronRight, File, Loader2 } from "lucide-react";

import { ListContainerFiles } from "@/socket";
import { cn } from "@/lib/utils";
import { useSessionContainers, type ContainerInfo } from "./use-containers";
import type { OpenFile } from "./file-preview";

const WORKSPACE_ROOT = "/workspace";

function joinPath(base: string, name: string) {
  return `${base}/${name}`;
}

type FileEntry = { name: string; type: "file" | "dir" };

function DirEntries({
  containerId,
  path,
  depth,
  selected,
  onOpenFile,
}: {
  containerId: string;
  path: string;
  depth: number;
  selected: OpenFile | null;
  onOpenFile: (file: OpenFile) => void;
}) {
  const key = `${containerId}:${path}`;
  const [state, setState] = React.useState<{
    key: string;
    entries: FileEntry[] | null;
    error: string | null;
  }>({ key, entries: null, error: null });

  // Clear the previous directory's listing as soon as the path changes.
  if (state.key !== key) {
    setState({ key, entries: null, error: null });
  }

  React.useEffect(() => {
    let cancelled = false;

    ListContainerFiles(containerId, path, (res) => {
      if (cancelled) return;
      setState((prev) =>
        prev.key !== key
          ? prev
          : res.ok
            ? { key, entries: res.files, error: null }
            : { key, entries: null, error: res.error },
      );
    });

    return () => {
      cancelled = true;
    };
  }, [containerId, path, key]);

  const { entries, error } = state;

  if (error) {
    return (
      <p className="py-1 text-xs text-signal-error" style={{ paddingLeft: depth * 14 }}>
        {error}
      </p>
    );
  }

  if (!entries) {
    return (
      <div
        className="flex items-center gap-1.5 py-1 text-xs text-muted-foreground"
        style={{ paddingLeft: depth * 14 + 8 }}
      >
        <Loader2 className="size-3 animate-spin" />
        Loading…
      </div>
    );
  }

  if (entries.length === 0) {
    return (
      <p
        className="py-1 text-xs text-muted-foreground"
        style={{ paddingLeft: depth * 14 + 8 }}
      >
        Empty
      </p>
    );
  }

  return (
    <ul>
      {entries.map((entry) =>
        entry.type === "dir" ? (
          <DirNode
            key={entry.name}
            containerId={containerId}
            path={joinPath(path, entry.name)}
            name={entry.name}
            depth={depth}
            selected={selected}
            onOpenFile={onOpenFile}
          />
        ) : (
          <li key={entry.name}>
            <button
              type="button"
              onClick={() =>
                onOpenFile({
                  containerId,
                  path: joinPath(path, entry.name),
                })
              }
              style={{ paddingLeft: depth * 14 + 22 }}
              className={cn(
                "flex w-full items-center gap-1.5 rounded-md py-1 pr-2 text-left text-sm text-muted-foreground hover:bg-accent hover:text-accent-foreground",
                selected?.containerId === containerId &&
                  selected.path === joinPath(path, entry.name) &&
                  "bg-accent text-accent-foreground",
              )}
            >
              <File className="size-3.5 shrink-0" />
              <span className="truncate">{entry.name}</span>
            </button>
          </li>
        ),
      )}
    </ul>
  );
}

function DirNode({
  containerId,
  path,
  name,
  depth,
  selected,
  onOpenFile,
}: {
  containerId: string;
  path: string;
  name: string;
  depth: number;
  selected: OpenFile | null;
  onOpenFile: (file: OpenFile) => void;
}) {
  const [open, setOpen] = React.useState(false);

  return (
    <li>
      <Collapsible.Root open={open} onOpenChange={setOpen}>
        <Collapsible.Trigger
          style={{ paddingLeft: depth * 14 + 8 }}
          className="flex w-full items-center gap-1.5 rounded-md py-1 pr-2 text-left text-sm hover:bg-accent"
        >
          <ChevronRight
            className={cn(
              "size-3.5 shrink-0 text-muted-foreground transition-transform",
              open && "rotate-90",
            )}
          />
          <span className="truncate">{name}</span>
        </Collapsible.Trigger>
        <Collapsible.Content>
          {open ? (
            <DirEntries
              containerId={containerId}
              path={path}
              depth={depth + 1}
              selected={selected}
              onOpenFile={onOpenFile}
            />
          ) : null}
        </Collapsible.Content>
      </Collapsible.Root>
    </li>
  );
}

function ContainerNode({
  container,
  selected,
  onOpenFile,
}: {
  container: ContainerInfo;
  selected: OpenFile | null;
  onOpenFile: (file: OpenFile) => void;
}) {
  const [open, setOpen] = React.useState(false);

  return (
    <Collapsible.Root open={open} onOpenChange={setOpen}>
      <Collapsible.Trigger className="flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-sm font-medium hover:bg-accent">
        <ChevronRight
          className={cn(
            "size-3.5 shrink-0 transition-transform",
            open && "rotate-90",
          )}
        />
        <Box className="size-3.5 shrink-0 text-signal-sandbox" />
        <span className="min-w-0 flex-1 truncate text-left">
          {container.name}
        </span>
        {container.status ? (
          <span className="shrink-0 text-xs text-muted-foreground">
            {container.status}
          </span>
        ) : null}
      </Collapsible.Trigger>
      <Collapsible.Content>
        {open ? (
          <DirEntries
            containerId={container.id}
            path={WORKSPACE_ROOT}
            depth={1}
            selected={selected}
            onOpenFile={onOpenFile}
          />
        ) : null}
      </Collapsible.Content>
    </Collapsible.Root>
  );
}

/*
 * Lists the containers created in a session as a lazily-expanding file tree,
 * backed by `client:files:list`. New containers created mid-run appear live
 * via `server:container:created` (see `useSessionContainers`).
 */
export function ContainerTree({
  sessionId,
  selected,
  onOpenFile,
}: {
  sessionId: string | null;
  selected: OpenFile | null;
  onOpenFile: (file: OpenFile) => void;
}) {
  const containers = useSessionContainers(sessionId);

  if (!sessionId) {
    return (
      <p className="px-3 py-4 text-sm text-muted-foreground">
        Select a session to see its containers.
      </p>
    );
  }

  if (containers.length === 0) {
    return (
      <p className="px-3 py-4 text-sm text-muted-foreground">
        No containers created yet. Ask the agent to create one.
      </p>
    );
  }

  return (
    <div className="space-y-0.5 overflow-y-auto px-2 py-2">
      {containers.map((container) => (
        <ContainerNode
          key={container.id}
          container={container}
          selected={selected}
          onOpenFile={onOpenFile}
        />
      ))}
    </div>
  );
}
