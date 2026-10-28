"use client";

import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  sortableKeyboardCoordinates,
  rectSortingStrategy,
} from "@dnd-kit/sortable";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Image as IKImage } from "@imagekit/next";
import { getImageKitProps } from "@/shared/lib/utils/imagekit";
import { GripVertical, X } from "lucide-react";
import { cn } from "@/shared/lib/utils/general-utils";

interface SortableImageProps {
  id: string;
  image: string;
  index: number;
  onDelete: (index: number) => void;
}

function SortableImage({ id, image, index, onDelete }: SortableImageProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id,
  });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    zIndex: isDragging ? 50 : 1,
    opacity: isDragging ? 0.8 : 1,
  };

  const props = getImageKitProps(image, "thumb");

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={cn("group relative select-none", isDragging && "rotate-2 scale-105")}
      {...attributes}
    >
      <div className="relative size-24 cursor-grab overflow-hidden rounded-xl bg-glass-inset ring-1 ring-inset ring-glass-border transition-shadow hover:shadow-md active:cursor-grabbing">
        <IKImage
          src={props.src}
          alt={`${index === 0 ? "Cover" : "Gallery"} photo ${index + 1}`}
          width={props.width}
          height={props.height}
          sizes={props.sizes}
          loading={props.loading}
          fetchPriority={props.fetchPriority}
          transformation={props.transformation}
          className="size-full select-none object-cover"
          draggable={false}
        />

        {/* Drag handle */}
        <div
          className="absolute inset-0 flex items-center justify-center bg-dark-bg/0 transition-colors group-hover:bg-dark-bg/25"
          {...listeners}
        >
          <GripVertical className="size-5 text-white opacity-0 drop-shadow-md transition-opacity group-hover:opacity-100" />
        </div>

        {index === 0 ? (
          <span className="pointer-events-none absolute bottom-1.5 left-1.5 rounded-full bg-dark-bg/70 px-2 py-0.5 text-xs font-semibold text-white">
            Cover
          </span>
        ) : null}

        {/* Always shown: a phone has no hover. */}
        <button
          type="button"
          aria-label={`Remove photo ${index + 1}`}
          className="absolute right-1 top-1 z-20 grid size-7 place-items-center rounded-full bg-dark-bg/70 text-white transition-colors hover:bg-destructive"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onDelete(index);
          }}
        >
          <X className="size-3.5" />
        </button>
      </div>
    </div>
  );
}

interface PhotoGridProps {
  images: string[];
  onReorder: (oldIndex: number, newIndex: number) => void;
  onDelete: (index: number) => void;
}

export function PhotoGrid({ images, onReorder, onDelete }: PhotoGridProps) {
  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );

  function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;

    if (over && active.id !== over.id) {
      const oldIndex = images.findIndex((image) => `image-${image}` === active.id);
      const newIndex = images.findIndex((image) => `image-${image}` === over.id);

      if (oldIndex !== -1 && newIndex !== -1) {
        onReorder(oldIndex, newIndex);
      }
    }
  }

  const imageIds = images.map((image) => `image-${image}`);

  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
      <SortableContext items={imageIds} strategy={rectSortingStrategy}>
        <div className="flex flex-wrap gap-3 justify-start">
          {images.map((image, index) => (
            <SortableImage
              key={`image-${image}`}
              id={`image-${image}`}
              image={image}
              index={index}
              onDelete={onDelete}
            />
          ))}
        </div>
      </SortableContext>
    </DndContext>
  );
}
