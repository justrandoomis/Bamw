export interface BannerDraft {
  imageUrl: string;
  targetUrl: string;
  startDate: string;
  endDate: string;
  posX: number;
  posY: number;
  scale: number;
  bgColor: string;
  width?: string;
  height?: string;
  id?: string;
}

export interface NewGameRequest {
  id: string;
  game_name: string;
  user_id: string;
  user_name?: string;
  status: "pending" | "approved" | "rejected";
  created_at: string;
}

export interface ProblemSolution {
  id: string;
  title: string;
  description: string;
  steps: string[];
  images: string[];
  category: string;
  created_at: string;
}
