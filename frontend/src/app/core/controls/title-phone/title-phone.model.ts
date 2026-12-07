import { required, SchemaPathTree } from '@angular/forms/signals';

export interface TitlePhone {
  title: string;
  phone: string;
}

export function buildAccountSection(a: SchemaPathTree<TitlePhone>) {
  required(a.title, { message: 'Title is required' });
  required(a.phone, { message: 'Phone number is required' });
}
