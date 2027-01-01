import {
  Column,
  Entity,
  Index,
  PrimaryColumn,
  PrimaryGeneratedColumn,
} from "typeorm";
import type { Edit } from "./planner";
import type { Position, Score } from "./tower";
import type { CommandData } from "./show";

export type State = Position & {
  phase: string;
  version: number;
  pending: number[];
};

@Entity("score")
export class ScoreRow {
  @PrimaryColumn({ type: "varchar" }) id!: string;
  @Column({ type: "varchar" }) title!: string;
  @Column("simple-json") body!: Score;
  @Column({ name: "parent_id", type: "varchar", nullable: true }) parentId!:
    string | null;
  @Column("simple-json", { nullable: true }) edits!: Edit[] | null;
  @Column({ type: "varchar" }) at!: string;
}
@Entity("model")
export class ModelRow {
  @PrimaryColumn({ type: "varchar" }) id!: string;
  @Column({ type: "varchar" }) version!: string;
  @Column("simple-json") body!: object;
  @Column({ type: "varchar" }) at!: string;
}
@Entity("show")
export class Show {
  @PrimaryColumn({ type: "varchar" }) id!: string;
  @Column("simple-json") state!: State;
  @Column({ name: "score_id", type: "varchar" }) scoreId!: string;
  @Column({ name: "model_id", type: "varchar" }) modelId!: string;
  @Column({ name: "parent_show", type: "varchar", nullable: true })
  parentShow!: string | null;
}
@Entity("decision")
@Index(["show", "version"], { unique: true })
@Index(["show", "key"], { unique: true })
export class Decision {
  @PrimaryGeneratedColumn() seq!: number;
  @Column({ type: "varchar" }) show!: string;
  @Column({ type: "integer" }) version!: number;
  @Column({ type: "varchar" }) actor!: string;
  @Column({ type: "varchar" }) key!: string;
  @Column("simple-json") command!: CommandData;
  @Column("simple-json") snapshot!: State;
  @Column("simple-json", { nullable: true }) response!: unknown;
  @Column({ name: "score_id", type: "varchar" }) scoreId!: string;
  @Column({ name: "model_id", type: "varchar" }) modelId!: string;
  @Column({ name: "request_id", type: "varchar", nullable: true }) requestId!:
    string | null;
  @Column({ type: "varchar" }) at!: string;
}
@Entity("revoked_session")
export class RevokedSession {
  @PrimaryColumn({ type: "varchar" }) jti!: string;
  @Column({ name: "expires_at", type: "integer" }) expiresAt!: number;
}
