export interface User {
  UserID: number;
  RoleID: number;
  FullName: string;
  Email: string;
  RoleName: string;
  Phone?: string;
  StudentCode?: string | null;
  ClassName?: string;
  AccessToken?: string;
}

export interface Category {
  CategoryID: number;
  CategoryName: string;
  Description?: string;
}

export interface Location {
  LocationID: number;
  LocationName: string;
  Building?: string;
  Floor?: string;
}

export interface StorageLocation {
  StorageLocationID: number;
  StorageName: string;
  LocationDescription?: string;
  Capacity?: number;
  CurrentQuantity: number;
  ResponsibleUserID?: number;
}

export interface LostReport {
  LostReportID: number;
  UserID: number;
  UserName: string;
  UserPhone?: string;
  CategoryID: number;
  CategoryName: string;
  LocationID?: number;
  LocationName?: string;
  Title: string;
  Description?: string;
  LostDate: string;
  DistinguishingFeatures?: string;
  RewardAmount?: number;
  Status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'FOUND' | 'CLOSED';
  ApprovedBy?: number;
  ApprovedAt?: string;
  ImageURL?: string;
  CreatedAt: string;
}

export interface Item {
  ItemID: number;
  CategoryID: number;
  CategoryName: string;
  LocationID?: number;
  LocationName?: string;
  ItemName: string;
  Description?: string;
  IdentifyingFeatures?: string;
  FoundDate: string;
  Status: 'FOUND' | 'RECEIVED' | 'STORED' | 'VERIFYING' | 'CLAIMED' | 'RETURNED' | 'EXPIRED' | 'DISPOSED';
  StorageLocationID?: number | null;
  StorageName?: string | null;
  TrackingCode: string;
  ReceivedAt?: string;
  ReceivedBy?: number;
  ReturnedAt?: string;
  ImageURL?: string;
  CreatedAt: string;
  FoundReportID?: number;
  FoundByUserID?: number;
  FinderName?: string;
  FinderPhone?: string;
  FinderEmail?: string;
  FoundReportStatus?: string;
  AwaitingHandover?: boolean; // đã xác minh chủ, chờ chủ đồ xác nhận đã nhận
  HasHiddenFeatures?: boolean; // có đặc điểm nhận dạng nhưng chỉ nhân viên và người nhặt được xem
}

export interface FoundReport {
  FoundReportID: number;
  ItemID: number;
  ItemName: string;
  TrackingCode: string;
  FoundByUserID: number;
  FinderName: string;
  FinderPhone?: string;
  FinderEmail?: string;
  ReportDescription?: string;
  ReportedAt: string;
  FoundReportStatus: 'PENDING' | 'APPROVED' | 'REJECTED' | 'RECEIVED' | 'CLOSED';
  ApprovedBy?: number | null;
  ApprovedAt?: string | null;
  ItemStatus: string;
  FoundDate: string;
  CategoryID: number;
  CategoryName: string;
  LocationID?: number;
  LocationName?: string;
  StorageLocationID?: number | null;
  StorageName?: string | null;
  Description?: string;
  IdentifyingFeatures?: string;
  ImageURL?: string;
}

export interface Claim {
  ClaimID: number;
  ItemID: number;
  ItemName: string;
  TrackingCode?: string;
  ItemStatus?: string;
  StorageLocationID?: number | null;
  StorageName?: string | null;
  UserID: number;
  UserName: string;
  UserEmail: string;
  UserPhone?: string;
  ClaimReason?: string;
  OwnershipEvidence?: string;
  Status: 'PENDING' | 'VERIFYING' | 'APPROVED' | 'REJECTED' | 'CANCELLED';
  SubmittedAt: string;
  ReviewedBy?: number;
  ReviewedAt?: string;
  RejectionReason?: string;
  ReturnDate?: string;
  ReturnMethod?: string;
  ReturnNotes?: string;
  FoundByUserID?: number;
  FinderName?: string;
  FinderPhone?: string;
  AwaitingHandover?: boolean; // đã duyệt, chờ chủ đồ xác nhận đã nhận
}

export interface MatchSuggestion {
  MatchID: number;
  LostReportID: number;
  LostTitle: string;
  ItemID: number;
  ItemName: string;
  MatchScore: number;
  Reason: string;
  Status: 'PENDING' | 'CONFIRMED' | 'REJECTED';
  CreatedAt: string;
}

export interface AdminStats {
  totalLost: number;
  pendingLost: number;
  totalFound?: number;
  pendingFound?: number;
  totalItems: number;
  storedItems: number;
  returnedItems: number;
  pendingClaims: number;
  totalUsers: number;
  totalClassified?: number;
  pendingClassified?: number;
  activeClassified?: number;
  inProgressClassified?: number;
}

export interface AuditLog {
  LogID: number;
  Action: string;
  EntityName: string;
  EntityID: number;
  UserID: number;
  Details: string;
  CreatedAt: string;
}

export interface UserReport {
  ReportID: number;
  ReportedByUserID: number;
  ReportedByName: string;
  TargetTitle: string;
  Reason: string;
  Status: 'PENDING' | 'PROCESSING' | 'RESOLVED' | 'REJECTED';
  PostID?: number;
  LostReportID?: number;
  ItemID?: number;
  CreatedAt: string;
}

export interface ClassifiedCategory {
  ClassifiedCategoryID: number;
  CategoryName: string;
  Description?: string;
  IsActive?: boolean;
  CreatedAt?: string;
}

export interface ClassifiedImage {
  ImageID: number;
  PostID: number;
  ImageURL: string;
  IsPrimary: boolean;
  CreatedAt: string;
}

export interface ClassifiedComment {
  CommentID: number;
  PostID: number;
  UserID: number;
  UserName: string;
  StudentCode?: string;
  CommentText: string;
  CreatedAt: string;
}

export type ClassifiedPostType = 'SELL' | 'BUY' | 'RENT' | 'ROOMMATE' | 'DELIVERY' | 'SERVICES' | 'HELP' | 'FREE_GIVEAWAY';
export type ClassifiedPostStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'IN_PROGRESS' | 'SOLD' | 'EXPIRED' | 'CLOSED';

export interface ClassifiedPost {
  PostID: number;
  UserID: number;
  UserName: string;
  UserPhone?: string;
  UserEmail?: string;
  StudentCode?: string | null;
  ClassName?: string;
  ClassifiedCategoryID: number;
  CategoryName: string;
  LocationID?: number;
  LocationName?: string;
  Building?: string;
  Floor?: string;
  Title: string;
  Description?: string;
  Price?: number | null;
  PostType: ClassifiedPostType;
  ContactPhone?: string | null;
  ContactZalo?: string | null;
  PostExpiryDate?: string | null;
  DeliveryDeadline?: string | null;
  AssignedToUserID?: number | null;
  AssignedUserName?: string | null;
  AssignedUserPhone?: string | null;
  AcceptedAt?: string | null;
  Status: ClassifiedPostStatus;
  ApprovedBy?: number | null;
  ApprovedAt?: string | null;
  ViewCount: number;
  CreatedAt: string;
  UpdatedAt?: string | null;
  ImageURL?: string;
  ImageCount?: number;
  CommentCount?: number;
  Images?: ClassifiedImage[];
  Comments?: ClassifiedComment[];
}

export interface AppNotification {
  NotificationID: number;
  Title: string;
  Message: string;
  NotificationType?: string | null;
  RelatedID?: number | null;
  IsRead: boolean;
  AgeSeconds: number;
}
