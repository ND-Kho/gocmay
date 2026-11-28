import type {Product, Category} from './catalogue.js';
export type AdminProduct = Product & {status:'active'|'inactive'; version:number};
export type AdminCategory = Category & {is_active:boolean};
export type ProductInput = Pick<Product,'categoryId'|'sku'|'slug'|'name'|'description'|'priceVnd'|'color'|'specs'> & {status:'active'|'inactive'};
export type InventoryMovement = {id:string; kind:string; quantity_delta:number; reason:string; created_at:string; actor_name:string|null};
