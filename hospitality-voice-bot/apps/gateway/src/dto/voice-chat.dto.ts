import { IsString, IsOptional, IsIn, IsArray } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class VoiceChatDto {
  @ApiPropertyOptional({ description: 'Base64 WAV audio từ tablet' })
  @IsOptional()
  @IsString()
  audioB64?: string;

  @ApiPropertyOptional({ description: 'Text chat (không cần audio)' })
  @IsOptional()
  @IsString()
  text?: string;

  @ApiProperty({ description: 'Session ID — giữ context conversation', example: 'session-abc123' })
  @IsString()
  sessionId: string;

  @ApiPropertyOptional({ description: 'Hotel ID — auto-fill từ API key nếu bỏ trống', example: 'hotel-demo-01' })
  @IsOptional()
  @IsString()
  hotelId?: string;

  @ApiPropertyOptional({ enum: ['vi','en','zh','ja','ko'], description: 'Override ngôn ngữ (mặc định auto-detect)' })
  @IsOptional()
  @IsIn(['vi', 'en', 'zh', 'ja', 'ko', 'fr', 'de'])
  preferredLang?: string;
}

export class IngestDocumentDto {
  @ApiProperty({ example: 'hotel-demo-01' })
  @IsOptional()
  @IsString()
  hotelId: string;

  @ApiPropertyOptional({ type: [String], description: 'Target hotels for multi-hotel ingest' })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  hotelIds?: string[] | string;

  @ApiProperty({ enum: ['vi','en','zh','ja','ko','all'] })
  @IsIn(['vi', 'en', 'zh', 'ja', 'ko', 'all'])
  lang: string;

  @ApiProperty({ enum: ['menu','policy','faq','room','service','general'] })
  @IsString()
  category: string;

  @ApiProperty({ example: 'menu-vi-2024' })
  @IsString()
  documentId: string;

  @ApiPropertyOptional({ description: 'Display filename/title for admin document list' })
  @IsOptional()
  @IsString()
  filename?: string;

  @ApiPropertyOptional({ enum: ['all','specific'], description: 'Internal RAG hotel scope' })
  @IsOptional()
  @IsIn(['all', 'specific'])
  hotelScope?: 'all' | 'specific';

  @ApiPropertyOptional({ enum: ['all','specific'], description: 'Internal RAG department scope' })
  @IsOptional()
  @IsIn(['all', 'specific'])
  departmentScope?: 'all' | 'specific';

  @ApiPropertyOptional({ description: 'Internal RAG department key when departmentScope=specific' })
  @IsOptional()
  @IsString()
  department?: string;

  @ApiPropertyOptional({ description: 'Optional service key for internal RAG metadata' })
  @IsOptional()
  @IsString()
  serviceKey?: string;

  @ApiProperty({ type: [String], description: 'Mảng text chunks đã được tách sẵn' })
  @IsString({ each: true })
  chunks: string[];
}

export class IngestFileDto {
  @ApiProperty({ example: 'hotel-demo-01' })
  @IsOptional()
  @IsString()
  hotelId: string;

  @ApiPropertyOptional({ type: [String], description: 'Target hotels for multi-hotel ingest' })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  hotelIds?: string[] | string;

  @ApiProperty({ enum: ['vi','en','zh','ja','ko','all'] })
  @IsIn(['vi', 'en', 'zh', 'ja', 'ko', 'all'])
  lang: string;

  @ApiProperty({ enum: ['menu','policy','faq','room','service','general'] })
  @IsString()
  category: string;

  @ApiPropertyOptional({ description: 'Auto-generate nếu bỏ trống' })
  @IsOptional()
  @IsString()
  documentId?: string;

  @ApiPropertyOptional({ enum: ['all','specific'], description: 'Internal RAG hotel scope' })
  @IsOptional()
  @IsIn(['all', 'specific'])
  hotelScope?: 'all' | 'specific';

  @ApiPropertyOptional({ enum: ['all','specific'], description: 'Internal RAG department scope' })
  @IsOptional()
  @IsIn(['all', 'specific'])
  departmentScope?: 'all' | 'specific';

  @ApiPropertyOptional({ description: 'Internal RAG department key when departmentScope=specific' })
  @IsOptional()
  @IsString()
  department?: string;

  @ApiPropertyOptional({ description: 'Optional service key for internal RAG metadata' })
  @IsOptional()
  @IsString()
  serviceKey?: string;
}

export class UpdateRagDocumentDto {
  @ApiProperty({ example: 'hotel-demo-01' })
  @IsString()
  hotelId: string;

  @ApiProperty({ enum: ['vi','en','zh','ja','ko','all'] })
  @IsIn(['vi', 'en', 'zh', 'ja', 'ko', 'all'])
  lang: string;

  @ApiProperty({ enum: ['menu','policy','faq','room','service','general'] })
  @IsString()
  category: string;

  @ApiProperty({ example: 'Room policy 2026' })
  @IsString()
  filename: string;

  @ApiPropertyOptional({ enum: ['all','specific'], description: 'Internal RAG hotel scope' })
  @IsOptional()
  @IsIn(['all', 'specific'])
  hotelScope?: 'all' | 'specific';

  @ApiPropertyOptional({ enum: ['all','specific'], description: 'Internal RAG department scope' })
  @IsOptional()
  @IsIn(['all', 'specific'])
  departmentScope?: 'all' | 'specific';

  @ApiPropertyOptional({ description: 'Internal RAG department key when departmentScope=specific' })
  @IsOptional()
  @IsString()
  department?: string;

  @ApiPropertyOptional({ description: 'Optional service key for internal RAG metadata' })
  @IsOptional()
  @IsString()
  serviceKey?: string;

  @ApiProperty({ type: [String] })
  @IsString({ each: true })
  chunks: string[];
}
