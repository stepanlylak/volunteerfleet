import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { ZodValidationPipe } from 'nestjs-zod';
import type {
  DocumentTemplateCreate,
  DocumentTemplateDetailsResponse,
  DocumentTemplateListQuery,
  DocumentTemplateListResponse,
  DocumentTemplateUpdate,
  DocumentTemplateVersionCreate,
  DocumentTemplateVersionParams,
  DocumentTemplateVersionResponse,
  DocumentTemplateVersionUpdate,
  JwtPayload,
} from '@volunteerfleet/shared';
import {
  documentTemplateCreateSchema,
  documentTemplateListQuerySchema,
  documentTemplateUpdateSchema,
  documentTemplateVersionCreateSchema,
  documentTemplateVersionParamsSchema,
  documentTemplateVersionUpdateSchema,
  idParamSchema,
  type IdParam,
} from '@volunteerfleet/shared';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { OrgRoles } from '../../common/decorators/org-roles.decorator.js';
import { DocumentTemplatesService } from './document-templates.service.js';

function requireOrg(user: JwtPayload | undefined): { userId: string; orgId: string } {
  if (!user) throw new Error('User required');
  if (!user.activeOrgId) throw new ForbiddenException('NO_ACTIVE_ORG');
  return { userId: user.sub, orgId: user.activeOrgId };
}

@ApiTags('document-templates')
@Controller('document-templates')
export class DocumentTemplatesController {
  constructor(private readonly service: DocumentTemplatesService) {}

  @Get()
  @OrgRoles('coordinator', 'volunteer', 'viewer')
  list(
    @Query(new ZodValidationPipe(documentTemplateListQuerySchema)) query: DocumentTemplateListQuery,
    @CurrentUser() user: JwtPayload | undefined,
  ): Promise<DocumentTemplateListResponse> {
    return this.service.list(query, requireOrg(user).orgId);
  }

  @Post()
  @OrgRoles('coordinator')
  create(
    @Body(new ZodValidationPipe(documentTemplateCreateSchema)) dto: DocumentTemplateCreate,
    @CurrentUser() user: JwtPayload | undefined,
  ): Promise<DocumentTemplateDetailsResponse> {
    const { userId, orgId } = requireOrg(user);
    return this.service.create(dto, userId, orgId);
  }

  @Get(':id')
  @OrgRoles('coordinator', 'volunteer', 'viewer')
  get(
    @Param(new ZodValidationPipe(idParamSchema)) params: IdParam,
    @CurrentUser() user: JwtPayload | undefined,
  ): Promise<DocumentTemplateDetailsResponse> {
    return this.service.get(params.id, requireOrg(user).orgId);
  }

  @Patch(':id')
  @OrgRoles('coordinator')
  update(
    @Param(new ZodValidationPipe(idParamSchema)) params: IdParam,
    @Body(new ZodValidationPipe(documentTemplateUpdateSchema)) dto: DocumentTemplateUpdate,
    @CurrentUser() user: JwtPayload | undefined,
  ): Promise<DocumentTemplateDetailsResponse> {
    const { userId, orgId } = requireOrg(user);
    return this.service.update(params.id, dto, userId, orgId);
  }

  @Delete(':id')
  @OrgRoles('coordinator')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(
    @Param(new ZodValidationPipe(idParamSchema)) params: IdParam,
    @CurrentUser() user: JwtPayload | undefined,
  ): Promise<void> {
    const { userId, orgId } = requireOrg(user);
    await this.service.remove(params.id, userId, orgId);
  }

  @Get(':id/versions/:versionId')
  @OrgRoles('coordinator', 'volunteer', 'viewer')
  getVersion(
    @Param(new ZodValidationPipe(documentTemplateVersionParamsSchema))
    params: DocumentTemplateVersionParams,
    @CurrentUser() user: JwtPayload | undefined,
  ): Promise<DocumentTemplateVersionResponse> {
    return this.service.getVersion(params.id, params.versionId, requireOrg(user).orgId);
  }

  @Post(':id/versions')
  @OrgRoles('coordinator')
  createVersion(
    @Param(new ZodValidationPipe(idParamSchema)) params: IdParam,
    @Body(new ZodValidationPipe(documentTemplateVersionCreateSchema))
    dto: DocumentTemplateVersionCreate,
    @CurrentUser() user: JwtPayload | undefined,
  ): Promise<DocumentTemplateVersionResponse> {
    const { userId, orgId } = requireOrg(user);
    return this.service.createVersion(params.id, dto, userId, orgId);
  }

  @Patch(':id/versions/:versionId')
  @OrgRoles('coordinator')
  updateVersion(
    @Param(new ZodValidationPipe(documentTemplateVersionParamsSchema))
    params: DocumentTemplateVersionParams,
    @Body(new ZodValidationPipe(documentTemplateVersionUpdateSchema))
    dto: DocumentTemplateVersionUpdate,
    @CurrentUser() user: JwtPayload | undefined,
  ): Promise<DocumentTemplateVersionResponse> {
    const { userId, orgId } = requireOrg(user);
    return this.service.updateVersion(params.id, params.versionId, dto, userId, orgId);
  }
}
