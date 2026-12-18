/**
 * Storage-flow contract the generic controller delegates to. Every
 * CrudService subclass satisfies it, so the controller stays
 * storage-agnostic.
 */
export interface CrudFlow<ListDto, CreateDto, UpdateDto> {
  list(): Promise<ListDto>;
  create(dto: CreateDto): Promise<unknown>;
  update(id: string, dto: UpdateDto): Promise<unknown>;
  remove(id: string): Promise<void>;
}

/**
 * Ready-made handler bodies of the generic CRUD stack (design D3;
 * generic-crud spec). Deliberately decoration-free: descendants declare the
 * routes and keep the explicit Swagger metadata on concrete classes, so the
 * OpenAPI document cannot lose descriptions (controller-dto-swagger skill).
 * Single-resource controllers bind `crud` and wrap these handlers; a
 * multi-resource controller (the taxi catalog) reuses the AdminCrudApi
 * envelope and calls its per-resource services directly.
 */
export abstract class CrudController<ListDto, CreateDto, UpdateDto> {
  protected abstract readonly crud: CrudFlow<ListDto, CreateDto, UpdateDto>;

  list(): Promise<ListDto> {
    return this.crud.list();
  }

  create(dto: CreateDto): Promise<unknown> {
    return this.crud.create(dto);
  }

  update(id: string, dto: UpdateDto): Promise<unknown> {
    return this.crud.update(id, dto);
  }

  remove(id: string): Promise<void> {
    return this.crud.remove(id);
  }
}
