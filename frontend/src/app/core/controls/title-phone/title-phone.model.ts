import { required, SchemaPathTree } from '@angular/forms/signals';

export interface TitlePhone {
  title: string;
  phone: string;
}

export function buildAccountSection(a: SchemaPathTree<TitlePhone>, phoneRequired = true) {
  required(a.title, { message: 'Title is required' });
  if (phoneRequired) required(a.phone, { message: 'Phone number is required' });
}
