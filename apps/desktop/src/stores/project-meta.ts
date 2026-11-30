/** Project metadata that moves between the gallery, archive and trash stores. */
export interface ProjectMeta {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  canvasWidth?: number;
  canvasHeight?: number;
}

/** Picks the shared metadata fields off a gallery, archive or trash record. */
export function toProjectMeta(item: ProjectMeta): ProjectMeta {
  return {
    id: item.id,
    name: item.name,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
    canvasWidth: item.canvasWidth,
    canvasHeight: item.canvasHeight,
  };
}
