import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
} from 'typeorm';
import {
  NotificationChannel,
  NotificationStatus,
} from '../enums/sacco-domain.enum';

@Entity('notifications')
export class NotificationEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ length: 100, nullable: true })
  recipientMemberId: string | null;

  @Column({ length: 30, nullable: true })
  recipientPhoneNumber: string | null;

  @Column({ type: 'simple-enum', enum: NotificationChannel, default: NotificationChannel.SMS })
  channel: NotificationChannel;

  @Column({ length: 100, nullable: true })
  templateId: string | null;

  @Column({ type: 'text' })
  body: string;

  @Column({
    type: 'simple-enum',
    enum: NotificationStatus,
    default: NotificationStatus.PENDING,
  })
  status: NotificationStatus;

  @Column({ nullable: true })
  sentAt: Date | null;

  @Column({ length: 255, nullable: true })
  providerResponse: string | null;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
