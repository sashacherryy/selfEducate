import { Body, Controller, Delete, Get, HttpCode, NotFoundException, Param, Post, Put } from '@nestjs/common';
import { loadConfig } from '../config.js';
import { z } from 'zod';
import { ZodPipe } from '../common/zod.js';
import {
  AttemptBodySchema,
  BookmarkBodySchema,
  CodeBodySchema,
  CompleteBodySchema,
  DraftBodySchema,
  ReviewBodySchema,
  type AttemptBody,
  type DraftBody,
} from './dto.js';
import { LearnerService } from './learner.service.js';
import { ReviewService } from './review.service.js';
import { StudyService } from './study.service.js';
import { SystemService } from './system.service.js';

@Controller()
export class LearnerController {
  constructor(private readonly learner: LearnerService) {}

  @Get('state')
  state() {
    return this.learner.state();
  }

  @Get('survey')
  survey() {
    return this.learner.surveyOptions();
  }

  @Put('survey/draft')
  saveDraft(@Body(new ZodPipe(DraftBodySchema)) body: DraftBody) {
    return this.learner.saveDraft(body);
  }

  @Delete('survey/draft')
  @HttpCode(204)
  async clearDraft() {
    await this.learner.clearDraft();
  }

  @Post('survey/complete')
  complete(@Body(new ZodPipe(CompleteBodySchema)) body: z.infer<typeof CompleteBodySchema>) {
    return this.learner.completeOnboarding(body.answers);
  }

  @Post('goal')
  changeGoal(@Body(new ZodPipe(CompleteBodySchema)) body: z.infer<typeof CompleteBodySchema>) {
    return this.learner.changeGoal(body.answers);
  }

  @Get('roadmap')
  roadmap() {
    return this.learner.roadmap();
  }

  @Put('session')
  @HttpCode(204)
  async bookmark(@Body(new ZodPipe(BookmarkBodySchema)) body: z.infer<typeof BookmarkBodySchema>) {
    await this.learner.setBookmark(body.topicId, body.taskId);
  }
}

@Controller('topics')
export class StudyController {
  constructor(private readonly study: StudyService) {}

  @Get(':topicId')
  topic(@Param('topicId') topicId: string) {
    return this.study.topic(topicId);
  }

  /** Почати тему заново: нові варіанти завдань, найкращий результат і історія зберігаються. */
  @Post(':topicId/restart')
  @HttpCode(200)
  restart(@Param('topicId') topicId: string) {
    return this.study.restart(topicId);
  }

  @Post(':topicId/theory-read')
  @HttpCode(204)
  async theoryRead(@Param('topicId') topicId: string) {
    await this.study.markTheoryRead(topicId);
  }

  @Get(':topicId/tasks/:taskId')
  task(@Param('topicId') topicId: string, @Param('taskId') taskId: string) {
    return this.study.task(topicId, taskId);
  }

  @Put(':topicId/tasks/:taskId/code')
  @HttpCode(204)
  async saveCode(
    @Param('topicId') topicId: string,
    @Param('taskId') taskId: string,
    @Body(new ZodPipe(CodeBodySchema)) body: z.infer<typeof CodeBodySchema>,
  ) {
    await this.study.saveCode(topicId, taskId, body.code);
  }

  @Delete(':topicId/tasks/:taskId/code')
  resetCode(@Param('topicId') topicId: string, @Param('taskId') taskId: string) {
    return this.study.resetCode(topicId, taskId);
  }

  @Get(':topicId/tasks/:taskId/solution')
  solution(@Param('topicId') topicId: string, @Param('taskId') taskId: string) {
    return this.study.solution(topicId, taskId, loadConfig().devTools);
  }

  @Post(':topicId/tasks/:taskId/attempts')
  @HttpCode(200)
  attempt(@Param('topicId') topicId: string, @Param('taskId') taskId: string, @Body(new ZodPipe(AttemptBodySchema)) body: AttemptBody) {
    return this.study.attempt(topicId, taskId, body);
  }
}

@Controller('review')
export class ReviewController {
  constructor(private readonly review: ReviewService) {}

  /** Картки, які пора повторити (з тем, які ви вже почали). */
  @Get()
  due() {
    return this.review.due();
  }

  @Post(':cardId')
  @HttpCode(200)
  grade(@Param('cardId') cardId: string, @Body(new ZodPipe(ReviewBodySchema)) body: z.infer<typeof ReviewBodySchema>) {
    return this.review.grade(cardId, body.grade);
  }
}

/** Лише з LEARN_DEV_TOOLS=1 (npm run dev вмикає): еталони для сторінки автоматичної перевірки контенту. */
@Controller('dev')
export class DevController {
  constructor(private readonly study: StudyService) {}

  @Get('code-tasks')
  codeTasks() {
    if (!loadConfig().devTools) throw new NotFoundException();
    return this.study.codeTasksForVerification();
  }
}

@Controller()
export class SystemController {
  constructor(private readonly system: SystemService) {}

  @Get('health')
  health() {
    return this.system.health();
  }

  @Get('doctor')
  doctor() {
    return this.system.doctor();
  }

  @Get('export')
  export() {
    return this.system.export();
  }

  @Post('import')
  @HttpCode(200)
  import(@Body() body: unknown) {
    return this.system.import(body);
  }

  @Post('reset')
  @HttpCode(204)
  async reset(@Body(new ZodPipe(z.object({ confirm: z.literal(true, 'Підтвердіть скидання: { "confirm": true }') }))) _body: unknown) {
    await this.system.reset();
  }
}
