'use client';

import React, { createContext, useContext } from 'react';
import { CATEGORIES as DEFAULT_CATEGORIES } from './constants';

export interface Categoria {
  id: string;
  name_pt: string;
  name_es: string;
  icon: string;
  count?: number;
  color?: string;
  active?: boolean;
  sort_order?: number;
}

const CategoriesContext = createContext<Categoria[]>(DEFAULT_CATEGORIES);

export function CategoriesProvider({
  categories,
  children,
}: {
  categories: Categoria[];
  children: React.ReactNode;
}) {
  return (
    <CategoriesContext.Provider value={categories?.length > 0 ? categories : DEFAULT_CATEGORIES}>
      {children}
    </CategoriesContext.Provider>
  );
}

export function useCategories() {
  return useContext(CategoriesContext);
}
