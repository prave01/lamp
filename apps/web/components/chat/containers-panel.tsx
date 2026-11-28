"use client";

import * as React from "react";
import { Box } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { ContainerTree } from "@/components/chat/container-tree";
import { FilePreview, type OpenFile } from "@/components/chat/file-preview";

/*
 * The session's containers, as a file tree, next to a syntax-highlighted
 * preview of whatever file is selected. Opens from the chat header.
 */
export function ContainersPanel({ sessionId }: { sessionId: string | null }) {
  const [open, setOpen] = React.useState(false);
  const [file, setFile] = React.useState<OpenFile | null>(null);

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button variant="outline" size="sm" disabled={!sessionId}>
          <Box />
          Containers
        </Button>
      </SheetTrigger>
      <SheetContent
        side="right"
        className="w-full gap-0 p-0 sm:max-w-3xl"
      >
        <SheetTitle className="sr-only">Session containers</SheetTitle>
        <SheetDescription className="sr-only">
          Browse the files inside each container created during this session.
        </SheetDescription>
        <div className="flex h-full min-h-0">
          <div className="min-h-0 w-56 shrink-0 overflow-y-auto border-r">
            <div className="border-b px-3 py-2.5 text-sm font-semibold">
              Containers
            </div>
            <ContainerTree
              sessionId={sessionId}
              selected={file}
              onOpenFile={setFile}
            />
          </div>
          <div className="min-h-0 min-w-0 flex-1">
            <FilePreview file={file} />
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
