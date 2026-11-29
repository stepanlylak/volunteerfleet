import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  DocumentTemplateCreate,
  DocumentTemplateUpdate,
  DocumentTemplateVersionCreate,
  DocumentTemplateVersionUpdate,
} from '@volunteerfleet/shared';
import {
  documentTemplatesApi,
  type DocumentTemplatesListParams,
} from '../api/documentTemplates.api';

const KEY = 'document-templates';

export function useDocumentTemplates(params?: DocumentTemplatesListParams) {
  return useQuery({
    queryKey: [KEY, 'list', params],
    queryFn: () => documentTemplatesApi.list(params),
  });
}

export function useDocumentTemplate(id: string | undefined) {
  return useQuery({
    queryKey: [KEY, 'detail', id],
    queryFn: () => documentTemplatesApi.get(id!),
    enabled: !!id,
  });
}

export function useDocumentTemplateVersion(id: string | undefined, versionId: string | undefined) {
  return useQuery({
    queryKey: [KEY, 'version', id, versionId],
    queryFn: () => documentTemplatesApi.getVersion(id!, versionId!),
    enabled: !!id && !!versionId,
  });
}

export function useCreateDocumentTemplate() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (dto: DocumentTemplateCreate) => documentTemplatesApi.create(dto),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: [KEY, 'list'] });
    },
  });
}

export function useUpdateDocumentTemplate() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, dto }: { id: string; dto: DocumentTemplateUpdate }) =>
      documentTemplatesApi.update(id, dto),
    onSuccess: (_, { id }) => {
      void queryClient.invalidateQueries({ queryKey: [KEY, 'list'] });
      void queryClient.invalidateQueries({ queryKey: [KEY, 'detail', id] });
    },
  });
}

export function useDeleteDocumentTemplate() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => documentTemplatesApi.remove(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: [KEY] });
    },
  });
}

export function useCreateDocumentTemplateVersion() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, dto }: { id: string; dto: DocumentTemplateVersionCreate }) =>
      documentTemplatesApi.createVersion(id, dto),
    onSuccess: (_, { id }) => {
      void queryClient.invalidateQueries({ queryKey: [KEY, 'list'] });
      void queryClient.invalidateQueries({ queryKey: [KEY, 'detail', id] });
    },
  });
}

export function useUpdateDocumentTemplateVersion() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      versionId,
      dto,
    }: {
      id: string;
      versionId: string;
      dto: DocumentTemplateVersionUpdate;
    }) => documentTemplatesApi.updateVersion(id, versionId, dto),
    onSuccess: (version, { id, versionId }) => {
      queryClient.setQueryData([KEY, 'version', id, versionId], version);
      void queryClient.invalidateQueries({ queryKey: [KEY, 'list'] });
      void queryClient.invalidateQueries({ queryKey: [KEY, 'detail', id] });
    },
  });
}
