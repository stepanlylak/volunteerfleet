import type {
  DocumentTemplateCreate,
  DocumentTemplateDetailsResponse,
  DocumentTemplateListResponse,
  DocumentTemplateUpdate,
  DocumentTemplateVersionCreate,
  DocumentTemplateVersionResponse,
  DocumentTemplateVersionUpdate,
} from '@volunteerfleet/shared';
import { http } from './client';

export interface DocumentTemplatesListParams {
  page?: number;
  pageSize?: number;
  search?: string;
}

export const documentTemplatesApi = {
  async list(params?: DocumentTemplatesListParams): Promise<DocumentTemplateListResponse> {
    const res = await http.get<DocumentTemplateListResponse>('/document-templates', { params });
    return res.data;
  },

  async get(id: string): Promise<DocumentTemplateDetailsResponse> {
    const res = await http.get<DocumentTemplateDetailsResponse>(`/document-templates/${id}`);
    return res.data;
  },

  async create(dto: DocumentTemplateCreate): Promise<DocumentTemplateDetailsResponse> {
    const res = await http.post<DocumentTemplateDetailsResponse>('/document-templates', dto);
    return res.data;
  },

  async update(id: string, dto: DocumentTemplateUpdate): Promise<DocumentTemplateDetailsResponse> {
    const res = await http.patch<DocumentTemplateDetailsResponse>(`/document-templates/${id}`, dto);
    return res.data;
  },

  async remove(id: string): Promise<void> {
    await http.delete(`/document-templates/${id}`);
  },

  async getVersion(id: string, versionId: string): Promise<DocumentTemplateVersionResponse> {
    const res = await http.get<DocumentTemplateVersionResponse>(
      `/document-templates/${id}/versions/${versionId}`,
    );
    return res.data;
  },

  async createVersion(
    id: string,
    dto: DocumentTemplateVersionCreate,
  ): Promise<DocumentTemplateVersionResponse> {
    const res = await http.post<DocumentTemplateVersionResponse>(
      `/document-templates/${id}/versions`,
      dto,
    );
    return res.data;
  },

  async updateVersion(
    id: string,
    versionId: string,
    dto: DocumentTemplateVersionUpdate,
  ): Promise<DocumentTemplateVersionResponse> {
    const res = await http.patch<DocumentTemplateVersionResponse>(
      `/document-templates/${id}/versions/${versionId}`,
      dto,
    );
    return res.data;
  },
};
