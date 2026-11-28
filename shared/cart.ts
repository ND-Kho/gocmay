import type {ProductKind} from './catalogue.js';
export type CartItem={
  id:string;productId:string;name:string;slug:string;categorySlug:ProductKind;color:string;
  quantity:number;version:number;unitPriceVnd:number;lineTotalVnd:number;stockQuantity:number;
  availability:'available'|'inactive'|'insufficient_stock';
};
export type Cart={items:CartItem[];totalQuantity:number;subtotalVnd:number;hasUnavailableItems:boolean};
