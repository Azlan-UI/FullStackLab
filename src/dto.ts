import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  Max,
  Min,
} from "class-validator";
import { BadRequestException, Injectable, PipeTransform } from "@nestjs/common";
const SHOW = /^[a-z0-9-]{1,40}$/;
const HASH = /^[a-f0-9]{16}$/;
export class Preview {
  @IsArray()
  @ArrayMinSize(2)
  @ArrayMaxSize(4)
  @IsInt({ each: true })
  target!: number[];
  @IsOptional() @IsInt() @Min(-1) @Max(3) stall?: number;
  @IsOptional() @IsInt() @Min(0) at?: number;
}
export class FreePreview extends Preview {
  @IsObject() score!: object;
  @IsOptional()
  @IsArray()
  @ArrayMinSize(2)
  @ArrayMaxSize(4)
  @IsInt({ each: true })
  @Min(0, { each: true })
  @Max(17, { each: true })
  cells?: number[];
  @IsOptional() @IsInt() @Min(0) @Max(8) tick?: number;
  @IsOptional() @IsBoolean() fault?: boolean;
}
export class NewShow {
  @Matches(SHOW) id!: string;
  @Matches(HASH) scoreId!: string;
  @IsOptional() @Matches(HASH) modelId?: string;
}
export class ScoreInput {
  @IsObject() score!: object;
  @IsOptional() @Matches(HASH) parentId?: string;
  @IsOptional() @Matches(HASH) modelId?: string;
}
export class Accept {
  @Matches(SHOW) parentShow!: string;
  @Matches(SHOW) newShow!: string;
}
export class ModelInput {
  @IsObject() @IsNotEmpty() model!: object;
}
export class LightInput {
  @IsNumber() @Min(0) @Max(100) contrast!: number;
  @IsNumber() @Min(0) @Max(100) focus!: number;
  @IsNumber() @Min(0) @Max(25) haze!: number;
  @IsOptional() @IsString() @Matches(HASH) modelId?: string;
}
@Injectable()
export class ShowName implements PipeTransform {
  transform(v: string) {
    if (!SHOW.test(v))
      throw new BadRequestException(
        "Show names use 1 to 40 lowercase letters, digits or hyphens",
      );
    return v;
  }
}
@Injectable()
export class Version implements PipeTransform {
  transform(v?: string) {
    if (v === undefined) return undefined;
    if (!/^\d{1,9}$/.test(v))
      throw new BadRequestException("Version must be a whole number");
    return Number(v);
  }
}
