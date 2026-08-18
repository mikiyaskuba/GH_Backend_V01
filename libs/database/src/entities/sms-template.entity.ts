import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
} from 'typeorm';

@Entity('sms_templates')
export class SmsTemplateEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ length: 100 })
  name: string;

  @Column({ length: 50 })
  category: string;

  /** Template body with {placeholders}, e.g. "Dear {name}, your balance is {amount}." */
  @Column({ type: 'text' })
  body: string;

  /** JSON array of placeholder names used in the body, e.g. ["name","amount"] */
  @Column({ type: 'text', nullable: true })
  variablesJson: string | null;

  @Column({ type: 'boolean', default: true })
  isActive: boolean;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
